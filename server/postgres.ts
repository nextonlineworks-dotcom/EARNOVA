import pg from 'pg';

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;
let poolUrlUsed = '';
let schemaInitPromise: Promise<void> | null = null;

function getRawDatabaseUrl(): string {
  return (process.env.DATABASE_URL || '').trim();
}

export function isPostgresConfigured(): boolean {
  const url = getRawDatabaseUrl();
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
}

function buildSanitizedConnectionConfig(rawUrl: string): pg.PoolConfig {
  let cleanUrl = rawUrl;
  let isLocalHost = false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    // node-postgres handles TLS via the ssl option; remove channel_binding param if present
    parsed.searchParams.delete('channel_binding');
    cleanUrl = parsed.toString();
  } catch {
    // Keep original URL if URL parsing fails; connection error will be sanitized
  }

  return {
    connectionString: cleanUrl,
    ssl: isLocalHost ? false : { rejectUnauthorized: true },
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };
}

export function getPool(): pg.Pool {
  const rawUrl = getRawDatabaseUrl();
  if (!rawUrl) {
    throw new Error('DATABASE_URL is not configured');
  }
  if (!poolInstance || poolUrlUsed !== rawUrl) {
    if (poolInstance) {
      poolInstance.end().catch(() => {});
    }
    poolUrlUsed = rawUrl;
    poolInstance = new Pool(buildSanitizedConnectionConfig(rawUrl));
    poolInstance.on('error', (err) => {
      console.error('[Postgres] Idle client error:', err.message);
    });
    schemaInitPromise = null;
  }
  return poolInstance;
}

export async function ensureSchema(): Promise<void> {
  if (!isPostgresConfigured()) return;
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      const pool = getPool();
      const client = await pool.connect();
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS app_documents (
            collection_path TEXT NOT NULL,
            doc_id TEXT NOT NULL,
            data JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at BIGINT NOT NULL,
            PRIMARY KEY (collection_path, doc_id)
          );
        `);
        await client.query(`
          CREATE INDEX IF NOT EXISTS idx_app_documents_collection
          ON app_documents (collection_path);
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS verification_state (
            key TEXT PRIMARY KEY,
            data JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at BIGINT NOT NULL
          );
        `);

        // Seed starter admin account and promo codes only if missing (idempotent)
        const nowMs = Date.now();
        await client.query(
          `INSERT INTO app_documents (collection_path, doc_id, data, updated_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (collection_path, doc_id) DO NOTHING`,
          [
            'users',
            '0926193920',
            JSON.stringify({
              personal: 0,
              income: 0,
              workDeposit: 0,
              status: 'active',
              currentLevel: 'VIP5',
              phoneNumber: '0926193920',
              fullName: 'Admin Council',
              password: process.env.INITIAL_ADMIN_PASSWORD || '85212121',
              invitedBy: '',
              createdAt: new Date(nowMs).toISOString(),
            }),
            nowMs,
          ]
        );

        await client.query(
          `INSERT INTO app_documents (collection_path, doc_id, data, updated_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (collection_path, doc_id) DO NOTHING`,
          [
            'promo_codes',
            'WELCOME50',
            JSON.stringify({
              code: 'WELCOME50',
              type: 'gift_box',
              amount: 50,
              maxUses: 100,
              maxUsesPerUser: 1,
              usageLimit: 100,
              claimedCount: 0,
              claimedUsers: [],
              targetUser: '',
              createdAt: { __localType: 'Timestamp', ms: nowMs },
            }),
            nowMs,
          ]
        );

        await client.query(
          `INSERT INTO app_documents (collection_path, doc_id, data, updated_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (collection_path, doc_id) DO NOTHING`,
          [
            'promo_codes',
            'LUCKY100',
            JSON.stringify({
              code: 'LUCKY100',
              type: 'lucky_wheel',
              amount: 1,
              maxUses: 100,
              maxUsesPerUser: 1,
              usageLimit: 100,
              claimedCount: 0,
              claimedUsers: [],
              targetUser: '',
              createdAt: { __localType: 'Timestamp', ms: nowMs - 1000 },
            }),
            nowMs,
          ]
        );
      } finally {
        client.release();
      }
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  await schemaInitPromise;
}

export async function queryPostgres<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  try {
    await ensureSchema();
    const pool = getPool();
    return await pool.query<T>(text, params);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Database operation failed';
    console.error('[Postgres] Query error:', msg);
    throw new Error('Database operation failed', { cause: error });
  }
}
