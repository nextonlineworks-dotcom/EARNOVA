import pg from 'pg';

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;
let poolUrlUsed = '';
let schemaInitPromise: Promise<void> | null = null;
let postgresCooldownUntil = 0;
let lastFallbackLogAt = 0;

const FALLBACK_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes before re-probing Neon

function getRawDatabaseUrl(): string {
  return (process.env.DATABASE_URL || '').trim();
}

export function isPostgresConfigured(): boolean {
  const url = getRawDatabaseUrl();
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
}

export function shouldUsePostgres(): boolean {
  return isPostgresConfigured() && Date.now() >= postgresCooldownUntil;
}

export function isPostgresFallbackActive(): boolean {
  return isPostgresConfigured() && Date.now() < postgresCooldownUntil;
}

export function markPostgresHealthy(): void {
  postgresCooldownUntil = 0;
}

export function markPostgresUnavailable(error: unknown): void {
  postgresCooldownUntil = Date.now() + FALLBACK_COOLDOWN_MS;
  schemaInitPromise = null;
  const now = Date.now();
  if (now - lastFallbackLogAt > 30_000) {
    lastFallbackLogAt = now;
    const rawMsg =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
        ? error
        : 'Database unavailable';
    console.warn(`[Postgres] Switched to local storage fallback for 5m (${rawMsg.slice(0, 160)})`);
  }
}

export function isPostgresQuotaOrConnectivityError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: unknown; message?: unknown; cause?: unknown };
  const cause = (err.cause && typeof err.cause === 'object' ? err.cause : null) as
    | { code?: unknown; message?: unknown }
    | null;
  const code = String(err.code || cause?.code || '').toUpperCase();
  const message = `${String(err.message || '')} ${String(cause?.message || '')}`.toLowerCase();

  // PostgreSQL resource/limit/connection error codes
  const fallbackCodes = new Set([
    '53100', // disk_full
    '53200', // out_of_memory
    '53300', // too_many_connections
    '53400', // configuration_limit_exceeded
    '57P01', // admin_shutdown
    '57P02', // crash_shutdown
    '57P03', // cannot_connect_now
    '08000', // connection_exception
    '08001', // sqlclient_unable_to_establish_sqlconnection
    '08003', // connection_does_not_exist
    '08004', // sqlserver_rejected_establishment_of_sqlconnection
    '08006', // connection_failure
    '08007', // transaction_resolution_unknown
    'ECONNREFUSED',
    'ENOTFOUND',
    'ETIMEDOUT',
    'ECONNRESET',
    'EPIPE',
    'EAI_AGAIN',
  ]);
  if (code && fallbackCodes.has(code)) return true;

  // Neon / hosted Postgres quota, compute-hour, storage, billing, and network messages
  const keywords = [
    'quota',
    'compute time',
    'data transfer',
    'limit exceeded',
    'exceeded the',
    'billing',
    'suspended',
    'disabled',
    'endpoint',
    'storage',
    'disk full',
    'too many connections',
    'too many clients',
    'remaining connection slots',
    'connection terminated',
    'connection timeout',
    'timeout expired',
    'econnrefused',
    'etimedout',
    'enotfound',
    'econnreset',
    'could not connect',
    'database operation failed',
    'network',
    'read-only',
  ];
  return keywords.some((kw) => message.includes(kw));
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
    const res = await pool.query<T>(text, params);
    markPostgresHealthy();
    return res;
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Database operation failed';
    console.error('[Postgres] Query error:', msg);
    if (isPostgresQuotaOrConnectivityError(error)) {
      markPostgresUnavailable(error);
    }
    throw new Error('Database operation failed', { cause: error });
  }
}
