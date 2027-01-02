import { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  ensureSchema,
  getPool,
  isPostgresQuotaOrConnectivityError,
  markPostgresHealthy,
  markPostgresUnavailable,
  queryPostgres,
  shouldUsePostgres,
} from './postgres.js';

type StoreMap = Record<string, Record<string, Record<string, unknown>>>;

interface FieldOp {
  __localOp: 'increment' | 'arrayUnion' | 'arrayRemove' | 'serverTimestamp' | 'deleteField';
  value?: unknown;
  values?: unknown[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const FALLBACK_FILE = path.resolve(DATA_DIR, 'app_store_db.json');
const DELETE_SENTINEL = Symbol('DELETE_FIELD');
const MAX_KEY_LEN = 180;
const SAFE_PATH_REGEX = /^[A-Za-z0-9_.\-/]+$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function ensureConfinedPath(target: string): string {
  const resolved = path.resolve(target);
  const rootWithSep = DATA_DIR.endsWith(path.sep) ? DATA_DIR : DATA_DIR + path.sep;
  if (resolved !== DATA_DIR && !resolved.startsWith(rootWithSep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

function isValidCollectionPath(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > MAX_KEY_LEN) return false;
  if (trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.includes('..') || trimmed.includes('//')) {
    return false;
  }
  if (!SAFE_PATH_REGEX.test(trimmed)) return false;
  return trimmed.split('/').every((seg) => seg.length > 0 && !FORBIDDEN_KEYS.has(seg));
}

function isValidDocId(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > MAX_KEY_LEN) return false;
  if (trimmed.includes('/') || trimmed.includes('..') || FORBIDDEN_KEYS.has(trimmed)) {
    return false;
  }
  return /^[A-Za-z0-9_.\-+@:]+$/.test(trimmed);
}

function isFieldOp(val: unknown): val is FieldOp {
  return !!val && typeof val === 'object' && !Array.isArray(val) && typeof (val as FieldOp).__localOp === 'string';
}

function toComparable(val: unknown): unknown {
  if (val && typeof val === 'object' && (val as Record<string, unknown>).__localType === 'Timestamp') {
    return (val as Record<string, unknown>).ms;
  }
  return val;
}

function deepEqual(a: unknown, b: unknown): boolean {
  const va = toComparable(a);
  const vb = toComparable(b);
  if (va === vb) return true;
  if (typeof va !== typeof vb || va === null || vb === null) return false;
  if (Array.isArray(va) && Array.isArray(vb)) {
    if (va.length !== vb.length) return false;
    return va.every((item, i) => deepEqual(item, vb[i]));
  }
  if (typeof va === 'object' && typeof vb === 'object') {
    const ka = Object.keys(va as Record<string, unknown>);
    const kb = Object.keys(vb as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    return ka.every((k) =>
      deepEqual((va as Record<string, unknown>)[k], (vb as Record<string, unknown>)[k])
    );
  }
  return false;
}

function sanitizeJsonValue(val: unknown, depth = 0): unknown {
  if (depth > 12) return undefined;
  if (val === null || val === undefined) return val;
  if (typeof val === 'string' || typeof val === 'boolean') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeJsonValue(item, depth + 1)).filter((x) => x !== undefined);
  }
  if (typeof val === 'object') {
    if (isFieldOp(val)) {
      if (val.__localOp === 'serverTimestamp') {
        return { __localType: 'Timestamp', ms: Date.now() };
      }
      return undefined;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      const sv = sanitizeJsonValue(v, depth + 1);
      if (sv !== undefined) out[k] = sv;
    }
    return out;
  }
  return undefined;
}

function applyFieldValue(existing: unknown, incoming: unknown): unknown {
  if (isFieldOp(incoming)) {
    switch (incoming.__localOp) {
      case 'increment': {
        const base = typeof existing === 'number' && Number.isFinite(existing) ? existing : 0;
        const delta = typeof incoming.value === 'number' && Number.isFinite(incoming.value) ? incoming.value : 0;
        return Number((base + delta).toFixed(6));
      }
      case 'arrayUnion': {
        const arr = Array.isArray(existing) ? [...existing] : [];
        for (const item of incoming.values || []) {
          const serialized = sanitizeJsonValue(item);
          if (serialized !== undefined && !arr.some((x) => deepEqual(x, serialized))) {
            arr.push(serialized);
          }
        }
        return arr;
      }
      case 'arrayRemove': {
        const arr = Array.isArray(existing) ? [...existing] : [];
        const toRemove = (incoming.values || []).map((item) => sanitizeJsonValue(item));
        return arr.filter((x) => !toRemove.some((r) => deepEqual(x, r)));
      }
      case 'serverTimestamp':
        return { __localType: 'Timestamp', ms: Date.now() };
      case 'deleteField':
        return DELETE_SENTINEL;
      default:
        return undefined;
    }
  }
  return sanitizeJsonValue(incoming);
}

function setNested(target: Record<string, unknown>, fieldPath: string, value: unknown): void {
  const parts = fieldPath.split('.').filter((p) => p && !FORBIDDEN_KEYS.has(p));
  if (parts.length === 0) return;
  let curr: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!curr[key] || typeof curr[key] !== 'object' || Array.isArray(curr[key])) {
      curr[key] = {};
    }
    curr = curr[key] as Record<string, unknown>;
  }
  const last = parts[parts.length - 1];
  const nextVal = applyFieldValue(curr[last], value);
  if (nextVal === DELETE_SENTINEL) {
    delete curr[last];
  } else if (nextVal !== undefined) {
    curr[last] = nextVal;
  }
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...target };
  for (const [key, val] of Object.entries(source)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (key.includes('.')) {
      setNested(result, key, val);
    } else if (isFieldOp(val)) {
      const applied = applyFieldValue(result[key], val);
      if (applied === DELETE_SENTINEL) {
        delete result[key];
      } else if (applied !== undefined) {
        result[key] = applied;
      }
    } else if (
      val !== null &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      (val as Record<string, unknown>).__localType !== 'Timestamp' &&
      result[key] &&
      typeof result[key] === 'object' &&
      !Array.isArray(result[key])
    ) {
      result[key] = deepMerge(result[key] as Record<string, unknown>, val as Record<string, unknown>);
    } else {
      const serialized = sanitizeJsonValue(val);
      if (serialized !== undefined) {
        result[key] = serialized;
      }
    }
  }
  return result;
}

function seedDefaultStore(store: StoreMap): StoreMap {
  const nowMs = Date.now();
  if (!store.users) store.users = {};
  if (!store.users['0926193920']) {
    store.users['0926193920'] = {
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
    };
  }
  if (!store.promo_codes) {
    store.promo_codes = {
      WELCOME50: {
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
      },
      LUCKY100: {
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
      },
    };
  }
  return store;
}

function loadFallbackStore(): StoreMap {
  try {
    const safeFile = ensureConfinedPath(FALLBACK_FILE);
    if (!fs.existsSync(safeFile)) {
      return seedDefaultStore({});
    }
    const raw = fs.readFileSync(safeFile, 'utf8');
    const parsed = JSON.parse(raw);
    return seedDefaultStore(parsed && typeof parsed === 'object' ? (parsed as StoreMap) : {});
  } catch {
    return seedDefaultStore({});
  }
}

function saveFallbackStore(store: StoreMap): void {
  const safeDir = ensureConfinedPath(DATA_DIR);
  const safeFile = ensureConfinedPath(FALLBACK_FILE);
  if (!fs.existsSync(safeDir)) {
    fs.mkdirSync(safeDir, { recursive: true });
  }
  const tmpFile = ensureConfinedPath(path.join(safeDir, 'app_store_db.tmp.json'));
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, safeFile);
}

let lastMirrorSaveAt = 0;
const MIRROR_THROTTLE_MS = 30_000;
const dirtyFallbackKeys = new Set<string>();

function fallbackDocKey(col: string, id: string): string {
  return `${col}::${id}`;
}

function mirrorSnapshotToLocal(docs: StoreMap, force = false): void {
  const now = Date.now();
  if (!force && now - lastMirrorSaveAt < MIRROR_THROTTLE_MS) return;
  try {
    // Keep any dirty local writes intact until they have been replayed back into Neon
    if (dirtyFallbackKeys.size > 0) return;
    saveFallbackStore(docs);
    lastMirrorSaveAt = now;
  } catch {
    // Ignore local mirror errors
  }
}

function mirrorSingleDocToLocal(col: string, id: string, data: Record<string, unknown> | null): void {
  try {
    const store = loadFallbackStore();
    if (data === null) {
      if (store[col] && id in store[col]) {
        delete store[col][id];
        saveFallbackStore(store);
      }
    } else {
      if (!store[col]) store[col] = {};
      store[col][id] = data;
      saveFallbackStore(store);
    }
    lastMirrorSaveAt = Date.now();
  } catch {
    // Ignore local mirror errors
  }
}

async function flushDirtyFallbackDocsToPostgres(): Promise<void> {
  if (dirtyFallbackKeys.size === 0 || !shouldUsePostgres()) return;
  const keys = Array.from(dirtyFallbackKeys);
  const store = loadFallbackStore();
  const pool = getPool();
  await ensureSchema();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const nowMs = Date.now();
    for (const key of keys) {
      const sep = key.indexOf('::');
      if (sep === -1) continue;
      const col = key.slice(0, sep);
      const id = key.slice(sep + 2);
      const data = store[col]?.[id];
      if (!data) {
        await client.query(
          'DELETE FROM app_documents WHERE collection_path = $1 AND doc_id = $2',
          [col, id]
        );
      } else {
        await client.query(
          `INSERT INTO app_documents (collection_path, doc_id, data, updated_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (collection_path, doc_id)
           DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          [col, id, JSON.stringify(data), nowMs]
        );
      }
    }
    await client.query('COMMIT');
    dirtyFallbackKeys.clear();
    markPostgresHealthy();
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (isPostgresQuotaOrConnectivityError(err)) {
      markPostgresUnavailable(err);
    }
    throw err;
  } finally {
    client.release();
  }
}

export function registerStoreRoutes(app: Express): void {
  app.use('/api/store', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/store/snapshot', async (_req: Request, res: Response) => {
    try {
      if (shouldUsePostgres()) {
        try {
          if (dirtyFallbackKeys.size > 0) {
            await flushDirtyFallbackDocsToPostgres();
          }
          const result = await queryPostgres<{
            collection_path: string;
            doc_id: string;
            data: Record<string, unknown>;
            updated_at: string;
          }>('SELECT collection_path, doc_id, data, updated_at FROM app_documents');

          const docs: StoreMap = {};
          let maxUpdatedAt = 0;
          for (const row of result.rows) {
            if (!docs[row.collection_path]) docs[row.collection_path] = {};
            docs[row.collection_path][row.doc_id] = row.data || {};
            const ts = Number(row.updated_at) || 0;
            if (ts > maxUpdatedAt) maxUpdatedAt = ts;
          }
          mirrorSnapshotToLocal(docs);
          res.json({ ok: true, backend: 'postgres', fallback: false, version: maxUpdatedAt, docs });
          return;
        } catch (pgErr) {
          if (!isPostgresQuotaOrConnectivityError(pgErr)) throw pgErr;
          markPostgresUnavailable(pgErr);
        }
      }

      const docs = loadFallbackStore();
      res.json({ ok: true, backend: 'file', fallback: true, version: Date.now(), docs });
    } catch {
      const docs = loadFallbackStore();
      res.json({ ok: true, backend: 'file', fallback: true, version: Date.now(), docs });
    }
  });

  app.get('/api/store/doc', async (req: Request, res: Response) => {
    const col = req.query.collection;
    const id = req.query.id;
    if (!isValidCollectionPath(col) || !isValidDocId(id)) {
      res.status(400).json({ error: 'Invalid collection or document ID.' });
      return;
    }

    try {
      if (shouldUsePostgres()) {
        try {
          const result = await queryPostgres<{ data: Record<string, unknown> }>(
            'SELECT data FROM app_documents WHERE collection_path = $1 AND doc_id = $2',
            [col, id]
          );
          if (result.rows.length === 0) {
            res.json({ exists: false, id, data: null, backend: 'postgres' });
            return;
          }
          res.json({ exists: true, id, data: result.rows[0].data || {}, backend: 'postgres' });
          return;
        } catch (pgErr) {
          if (!isPostgresQuotaOrConnectivityError(pgErr)) throw pgErr;
          markPostgresUnavailable(pgErr);
        }
      }

      const store = loadFallbackStore();
      const raw = store[col]?.[id];
      res.json({ exists: raw !== undefined, id, data: raw ?? null, backend: 'file', fallback: true });
    } catch {
      const store = loadFallbackStore();
      const raw = store[col]?.[id];
      res.json({ exists: raw !== undefined, id, data: raw ?? null, backend: 'file', fallback: true });
    }
  });

  app.post('/api/store/set', async (req: Request, res: Response) => {
    const col = req.body?.collection;
    const id = req.body?.id;
    const incoming = req.body?.data;
    const merge = Boolean(req.body?.merge);

    if (!isValidCollectionPath(col) || !isValidDocId(id)) {
      res.status(400).json({ error: 'Invalid collection or document ID.' });
      return;
    }
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      res.status(400).json({ error: 'Document payload must be an object.' });
      return;
    }

    const nowMs = Date.now();
    try {
      if (shouldUsePostgres()) {
        try {
          await ensureSchema();
          const pool = getPool();
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            let nextData: Record<string, unknown>;
            if (merge) {
              const existingRes = await client.query<{ data: Record<string, unknown> }>(
                'SELECT data FROM app_documents WHERE collection_path = $1 AND doc_id = $2 FOR UPDATE',
                [col, id]
              );
              const existingData = existingRes.rows[0]?.data || {};
              nextData = deepMerge(existingData, incoming as Record<string, unknown>);
            } else {
              nextData = deepMerge({}, incoming as Record<string, unknown>);
            }

            await client.query(
              `INSERT INTO app_documents (collection_path, doc_id, data, updated_at)
               VALUES ($1, $2, $3::jsonb, $4)
               ON CONFLICT (collection_path, doc_id)
               DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
              [col, id, JSON.stringify(nextData), nowMs]
            );
            await client.query('COMMIT');
            markPostgresHealthy();
            dirtyFallbackKeys.delete(fallbackDocKey(col, id));
            mirrorSingleDocToLocal(col, id, nextData);
            res.json({ ok: true, backend: 'postgres', fallback: false, id, data: nextData, updatedAt: nowMs });
            return;
          } catch (txErr) {
            await client.query('ROLLBACK').catch(() => {});
            if (isPostgresQuotaOrConnectivityError(txErr)) {
              markPostgresUnavailable(txErr);
            } else {
              console.error('[Store] Transaction error:', txErr instanceof Error ? txErr.message : String(txErr));
              throw txErr;
            }
          } finally {
            client.release();
          }
        } catch (pgErr) {
          if (!isPostgresQuotaOrConnectivityError(pgErr)) throw pgErr;
          markPostgresUnavailable(pgErr);
        }
      }

      const store = loadFallbackStore();
      if (!store[col]) store[col] = {};
      const existingData = merge ? store[col][id] || {} : {};
      const nextData = deepMerge(existingData, incoming as Record<string, unknown>);
      store[col][id] = nextData;
      saveFallbackStore(store);
      dirtyFallbackKeys.add(fallbackDocKey(col, id));
      res.json({ ok: true, backend: 'file', fallback: true, id, data: nextData, updatedAt: nowMs });
    } catch {
      const store = loadFallbackStore();
      if (!store[col]) store[col] = {};
      const existingData = merge ? store[col][id] || {} : {};
      const nextData = deepMerge(existingData, incoming as Record<string, unknown>);
      store[col][id] = nextData;
      saveFallbackStore(store);
      dirtyFallbackKeys.add(fallbackDocKey(col, id));
      res.json({ ok: true, backend: 'file', fallback: true, id, data: nextData, updatedAt: nowMs });
    }
  });

  app.post('/api/store/delete', async (req: Request, res: Response) => {
    const col = req.body?.collection;
    const id = req.body?.id;
    if (!isValidCollectionPath(col) || !isValidDocId(id)) {
      res.status(400).json({ error: 'Invalid collection or document ID.' });
      return;
    }

    try {
      if (shouldUsePostgres()) {
        try {
          await queryPostgres(
            'DELETE FROM app_documents WHERE collection_path = $1 AND doc_id = $2',
            [col, id]
          );
          dirtyFallbackKeys.delete(fallbackDocKey(col, id));
          mirrorSingleDocToLocal(col, id, null);
          res.json({ ok: true, backend: 'postgres', fallback: false });
          return;
        } catch (pgErr) {
          if (!isPostgresQuotaOrConnectivityError(pgErr)) throw pgErr;
          markPostgresUnavailable(pgErr);
        }
      }

      const store = loadFallbackStore();
      if (store[col] && id in store[col]) {
        delete store[col][id];
        saveFallbackStore(store);
      }
      dirtyFallbackKeys.add(fallbackDocKey(col, id));
      res.json({ ok: true, backend: 'file', fallback: true });
    } catch {
      const store = loadFallbackStore();
      if (store[col] && id in store[col]) {
        delete store[col][id];
        saveFallbackStore(store);
      }
      dirtyFallbackKeys.add(fallbackDocKey(col, id));
      res.json({ ok: true, backend: 'file', fallback: true });
    }
  });

  // One-time safe import of existing browser records without overwriting newer server records
  app.post('/api/store/sync-local', async (req: Request, res: Response) => {
    const docs = req.body?.docs;
    if (!docs || typeof docs !== 'object' || Array.isArray(docs)) {
      res.status(400).json({ error: 'Invalid sync payload.' });
      return;
    }

    const nowMs = Date.now();
    let imported = 0;

    try {
      if (shouldUsePostgres()) {
        try {
          await ensureSchema();
          const pool = getPool();
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            for (const [col, colDocs] of Object.entries(docs as Record<string, unknown>)) {
              if (!isValidCollectionPath(col) || !colDocs || typeof colDocs !== 'object' || Array.isArray(colDocs)) {
                continue;
              }
              for (const [id, rawDoc] of Object.entries(colDocs as Record<string, unknown>)) {
                if (!isValidDocId(id) || !rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
                  continue;
                }
                const cleaned = sanitizeJsonValue(rawDoc);
                if (!cleaned || typeof cleaned !== 'object') continue;
                const result = await client.query(
                  `INSERT INTO app_documents (collection_path, doc_id, data, updated_at)
                   VALUES ($1, $2, $3::jsonb, $4)
                   ON CONFLICT (collection_path, doc_id) DO NOTHING`,
                  [col, id, JSON.stringify(cleaned), nowMs]
                );
                if ((result.rowCount || 0) > 0) imported++;
              }
            }
            await client.query('COMMIT');
            markPostgresHealthy();
            res.json({ ok: true, backend: 'postgres', fallback: false, imported });
            return;
          } catch (txErr) {
            await client.query('ROLLBACK').catch(() => {});
            if (isPostgresQuotaOrConnectivityError(txErr)) {
              markPostgresUnavailable(txErr);
            } else {
              console.error('[Store] Sync import error:', txErr instanceof Error ? txErr.message : String(txErr));
              throw txErr;
            }
          } finally {
            client.release();
          }
        } catch (pgErr) {
          if (!isPostgresQuotaOrConnectivityError(pgErr)) throw pgErr;
          markPostgresUnavailable(pgErr);
        }
      }

      const store = loadFallbackStore();
      for (const [col, colDocs] of Object.entries(docs as Record<string, unknown>)) {
        if (!isValidCollectionPath(col) || !colDocs || typeof colDocs !== 'object' || Array.isArray(colDocs)) {
          continue;
        }
        if (!store[col]) store[col] = {};
        for (const [id, rawDoc] of Object.entries(colDocs as Record<string, unknown>)) {
          if (!isValidDocId(id) || !rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
            continue;
          }
          if (!(id in store[col])) {
            const cleaned = sanitizeJsonValue(rawDoc);
            if (cleaned && typeof cleaned === 'object') {
              store[col][id] = cleaned as Record<string, unknown>;
              dirtyFallbackKeys.add(fallbackDocKey(col, id));
              imported++;
            }
          }
        }
      }
      if (imported > 0) saveFallbackStore(store);
      res.json({ ok: true, backend: 'file', fallback: true, imported });
    } catch {
      res.json({ ok: true, backend: 'file', fallback: true, imported });
    }
  });
}
