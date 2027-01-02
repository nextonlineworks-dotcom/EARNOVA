import { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  isPostgresQuotaOrConnectivityError,
  markPostgresUnavailable,
  queryPostgres,
  shouldUsePostgres,
} from './postgres.js';

interface VerificationDb {
  adminGateSalt?: string;
  adminGateHash?: string;
  generatedCodes: Record<string, unknown>[];
  usedCodes: string[];
  giftCodes: Record<string, unknown>[];
  unlockCodes: Record<string, unknown>[];
  orderCodes: Record<string, unknown>[];
  users: Record<string, unknown>[];
  auditLogs: Record<string, unknown>[];
  systemConfig: Record<string, unknown>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.resolve(DATA_DIR, 'verification_db.json');

function ensureConfinedPath(target: string): string {
  const resolved = path.resolve(target);
  const rootWithSep = DATA_DIR.endsWith(path.sep) ? DATA_DIR : DATA_DIR + path.sep;
  if (resolved !== DATA_DIR && !resolved.startsWith(rootWithSep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

function defaultDb(): VerificationDb {
  return {
    generatedCodes: [],
    usedCodes: [],
    giftCodes: [],
    unlockCodes: [],
    orderCodes: [],
    users: [],
    auditLogs: [],
    systemConfig: {},
  };
}

function normalizeDb(parsed: Partial<VerificationDb> | null | undefined): VerificationDb {
  const base = defaultDb();
  if (!parsed || typeof parsed !== 'object') return base;
  return {
    ...base,
    ...parsed,
    generatedCodes: Array.isArray(parsed.generatedCodes) ? parsed.generatedCodes : [],
    usedCodes: Array.isArray(parsed.usedCodes) ? parsed.usedCodes : [],
    giftCodes: Array.isArray(parsed.giftCodes) ? parsed.giftCodes : [],
    unlockCodes: Array.isArray(parsed.unlockCodes) ? parsed.unlockCodes : [],
    orderCodes: Array.isArray(parsed.orderCodes) ? parsed.orderCodes : [],
    users: Array.isArray(parsed.users) ? parsed.users : [],
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    systemConfig: parsed.systemConfig && typeof parsed.systemConfig === 'object' ? parsed.systemConfig : {},
  };
}

function loadDb(): VerificationDb {
  try {
    const safeFile = ensureConfinedPath(DB_FILE);
    if (!fs.existsSync(safeFile)) return defaultDb();
    const raw = fs.readFileSync(safeFile, 'utf8');
    return normalizeDb(JSON.parse(raw) as Partial<VerificationDb>);
  } catch {
    return defaultDb();
  }
}

function saveDb(db: VerificationDb): void {
  const safeDir = ensureConfinedPath(DATA_DIR);
  const safeFile = ensureConfinedPath(DB_FILE);
  if (!fs.existsSync(safeDir)) {
    fs.mkdirSync(safeDir, { recursive: true });
  }
  const tmpFile = ensureConfinedPath(path.join(safeDir, 'verification_db.tmp.json'));
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, safeFile);
}

let dirtyVerificationFallback = false;

async function loadDbAsync(): Promise<VerificationDb> {
  if (shouldUsePostgres()) {
    try {
      if (dirtyVerificationFallback) {
        const localPending = loadDb();
        await queryPostgres(
          `INSERT INTO verification_state (key, data, updated_at)
           VALUES ($1, $2::jsonb, $3)
           ON CONFLICT (key)
           DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
          ['main', JSON.stringify(localPending), Date.now()]
        );
        dirtyVerificationFallback = false;
        return localPending;
      }

      const result = await queryPostgres<{ data: Partial<VerificationDb> }>(
        'SELECT data FROM verification_state WHERE key = $1',
        ['main']
      );
      if (result.rows.length > 0 && result.rows[0].data) {
        const normalized = normalizeDb(result.rows[0].data);
        try {
          saveDb(normalized);
        } catch {}
        return normalized;
      }
      // Seed Postgres on first read if local verification_db.json already has data
      const seeded = loadDb();
      await queryPostgres(
        `INSERT INTO verification_state (key, data, updated_at)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (key) DO NOTHING`,
        ['main', JSON.stringify(seeded), Date.now()]
      );
      return seeded;
    } catch (err) {
      if (isPostgresQuotaOrConnectivityError(err)) {
        markPostgresUnavailable(err);
        return loadDb();
      }
      throw err;
    }
  }
  return loadDb();
}

async function saveDbAsync(db: VerificationDb): Promise<void> {
  // Always keep local verification_db.json updated so Neon limit switches lose nothing
  try {
    saveDb(db);
  } catch {}

  if (shouldUsePostgres()) {
    try {
      await queryPostgres(
        `INSERT INTO verification_state (key, data, updated_at)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (key)
         DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
        ['main', JSON.stringify(db), Date.now()]
      );
      dirtyVerificationFallback = false;
      return;
    } catch (err) {
      if (isPostgresQuotaOrConnectivityError(err)) {
        markPostgresUnavailable(err);
        dirtyVerificationFallback = true;
        return;
      }
      throw err;
    }
  }
  dirtyVerificationFallback = true;
}

function wrapAsync(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch(() => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Database operation failed.' });
      }
    });
  };
}

// In-memory Bearer session tokens (never stored in localStorage)
const activeSessions = new Map<string, number>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function createSessionToken(): string {
  const token = crypto.randomBytes(24).toString('hex');
  activeSessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function isValidSessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const expiresAt = activeSessions.get(token);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

function extractBearer(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return undefined;
  return auth.slice(7).trim() || undefined;
}

function hashPinScrypt(pin: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return { salt, hash: derived };
}

function verifyPinTimingSafe(pin: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyEnvPin(pin: string): boolean {
  const envPin = process.env.ADMIN_GATE_PIN?.trim();
  if (!envPin) return false;
  const a = crypto.createHash('sha256').update(pin).digest();
  const b = crypto.createHash('sha256').update(envPin).digest();
  return crypto.timingSafeEqual(a, b);
}

function normalizeCodeKey(code: unknown): string {
  if (typeof code !== 'string') return '';
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizePhone(phone: unknown): string {
  if (typeof phone !== 'string' && typeof phone !== 'number') return '';
  let digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('00') && digits.length > 10) digits = digits.slice(2);
  if (digits.startsWith('251') && digits.length >= 11) digits = digits.slice(3);
  else if (digits.startsWith('254') && digits.length >= 11) digits = digits.slice(3);
  else if (digits.startsWith('234') && digits.length >= 12) digits = digits.slice(3);
  else if (digits.startsWith('44') && digits.length >= 11) digits = digits.slice(2);
  else if (digits.startsWith('1') && digits.length === 11) digits = digits.slice(1);
  return digits.replace(/^0+/, '');
}

function sanitizeRecord(obj: unknown, maxKeys = 40): Record<string, unknown> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const entries = Object.entries(obj as Record<string, unknown>).slice(0, maxKeys);
  const out: Record<string, unknown> = {};
  for (const [k, v] of entries) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof v === 'string') out[k] = v.slice(0, 2000);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
    else if (Array.isArray(v)) out[k] = v.slice(0, 200);
    else if (typeof v === 'object') out[k] = v;
  }
  return out;
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!isValidSessionToken(token)) {
    res.status(401).json({ error: 'Admin gate verification required.' });
    return;
  }
  next();
}

export function registerVerificationRoutes(app: Express): void {
  // ── Admin Gate Auth ──────────────────────────────────────────────────────
  app.get('/api/admin/gate-status', wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    const hasEnvPin = Boolean(process.env.ADMIN_GATE_PIN?.trim());
    const configured = hasEnvPin || Boolean(db.adminGateHash && db.adminGateSalt);
    res.json({ configured, source: hasEnvPin ? 'env' : configured ? 'server' : 'unset' });
  }));

  app.post('/api/admin/gate-setup', wrapAsync(async (req: Request, res: Response) => {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (pin.length < 4 || pin.length > 64) {
      res.status(400).json({ error: 'PIN must be between 4 and 64 characters.' });
      return;
    }
    const envPin = process.env.ADMIN_GATE_PIN?.trim();
    if (envPin) {
      res.status(403).json({ error: 'Admin gate is locked by ADMIN_GATE_PIN environment variable.' });
      return;
    }
    const db = await loadDbAsync();
    if (db.adminGateHash && db.adminGateSalt) {
      res.status(409).json({ error: 'Admin gate PIN is already configured.' });
      return;
    }
    const { salt, hash } = hashPinScrypt(pin);
    db.adminGateSalt = salt;
    db.adminGateHash = hash;
    await saveDbAsync(db);
    const token = createSessionToken();
    res.json({ ok: true, token });
  }));

  app.post('/api/admin/gate-verify', wrapAsync(async (req: Request, res: Response) => {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!pin) {
      res.status(400).json({ error: 'PIN is required.' });
      return;
    }
    const db = await loadDbAsync();
    const envPin = process.env.ADMIN_GATE_PIN?.trim();
    let valid = false;
    if (envPin) {
      valid = verifyEnvPin(pin);
    } else if (db.adminGateHash && db.adminGateSalt) {
      valid = verifyPinTimingSafe(pin, db.adminGateSalt, db.adminGateHash);
    } else {
      res.status(409).json({ error: 'Admin gate is not configured yet. Please set a PIN first.' });
      return;
    }
    if (!valid) {
      res.status(401).json({ error: 'Invalid admin gate PIN.' });
      return;
    }
    const token = createSessionToken();
    res.json({ ok: true, token });
  }));

  app.post('/api/admin/gate-lock', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (token) activeSessions.delete(token);
    res.json({ ok: true });
  });

  // ── Recharge / Withdrawal Generated Codes ────────────────────────────────
  app.get('/api/recharge-codes/generated', requireAdminAuth, wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    res.json({ codes: db.generatedCodes });
  }));

  app.post('/api/recharge-codes/generated', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const entry = sanitizeRecord(req.body);
    const normCode = normalizeCodeKey(entry.normalizedCode || entry.code);
    if (!normCode) {
      res.status(400).json({ error: 'Code is required.' });
      return;
    }
    const db = await loadDbAsync();
    entry.normalizedCode = normCode;
    entry.id = typeof entry.id === 'string' && entry.id ? entry.id : `rc_${Date.now()}`;
    entry.createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : Date.now();
    db.generatedCodes = [
      entry,
      ...db.generatedCodes.filter((c) => normalizeCodeKey(c.normalizedCode || c.code) !== normCode),
    ].slice(0, 500);
    await saveDbAsync(db);
    res.json({ ok: true, entry });
  }));

  // ── Used Codes (single-use registry) ─────────────────────────────────────
  app.get('/api/recharge-codes/used', wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    res.json({ usedCodes: db.usedCodes });
  }));

  app.post('/api/recharge-codes/used', wrapAsync(async (req: Request, res: Response) => {
    const codeKey = normalizeCodeKey(req.body?.code);
    if (!codeKey || codeKey.length < 8 || codeKey.length > 20) {
      res.status(400).json({ error: 'Valid code is required.' });
      return;
    }
    const db = await loadDbAsync();
    if (db.usedCodes.includes(codeKey)) {
      res.status(409).json({ error: 'Code already used.', used: true });
      return;
    }
    db.usedCodes = [codeKey, ...db.usedCodes].slice(0, 5000);
    const usedByPhone = normalizePhone(req.body?.phone);
    db.generatedCodes = db.generatedCodes.map((c) =>
      normalizeCodeKey(c.normalizedCode || c.code) === codeKey
        ? { ...c, usedAt: Date.now(), usedByPhone: usedByPhone || c.usedByPhone }
        : c
    );
    await saveDbAsync(db);
    res.json({ ok: true, code: codeKey });
  }));

  // ── Gift Codes ───────────────────────────────────────────────────────────
  app.get('/api/gift-codes', wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    const isAdmin = isValidSessionToken(extractBearer(_req));
    if (isAdmin) {
      res.json({ giftCodes: db.giftCodes });
      return;
    }
    // Non-admin callers only see summary for offline sync
    const phone = normalizePhone(_req.query.phone);
    if (!phone) {
      res.json({ giftCodes: [] });
      return;
    }
    const matching = db.giftCodes.filter((g) => {
      const bound = normalizePhone(g.normalizedPhone || g.boundPhone);
      return bound && bound === phone && g.active !== false;
    });
    res.json({ giftCodes: matching });
  }));

  app.post('/api/gift-codes', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const entry = sanitizeRecord(req.body);
    const code = normalizeCodeKey(entry.normalizedCode || entry.code);
    if (!code || code.length < 3) {
      res.status(400).json({ error: 'Gift code is required.' });
      return;
    }
    const amount = Number(entry.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Amount must be positive.' });
      return;
    }
    const db = await loadDbAsync();
    entry.normalizedCode = code;
    entry.id = typeof entry.id === 'string' && entry.id ? entry.id : `gc_${Date.now()}`;
    entry.createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : Date.now();
    entry.active = entry.active !== false;
    db.giftCodes = [
      entry,
      ...db.giftCodes.filter((g) => normalizeCodeKey(g.normalizedCode || g.code) !== code),
    ].slice(0, 500);
    await saveDbAsync(db);
    res.json({ ok: true, entry });
  }));

  app.delete('/api/gift-codes/:id', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const target = String(req.params.id || '');
    const targetKey = normalizeCodeKey(target);
    const db = await loadDbAsync();
    db.giftCodes = db.giftCodes.filter(
      (g) => String(g.id) !== target && normalizeCodeKey(g.normalizedCode || g.code) !== targetKey
    );
    await saveDbAsync(db);
    res.json({ ok: true });
  }));

  app.post('/api/gift-codes/claim', wrapAsync(async (req: Request, res: Response) => {
    const codeKey = normalizeCodeKey(req.body?.code);
    const phone = normalizePhone(req.body?.phone);
    if (!codeKey || !phone) {
      res.status(400).json({ error: 'Code and phone are required.' });
      return;
    }
    const db = await loadDbAsync();
    const idx = db.giftCodes.findIndex((g) => normalizeCodeKey(g.normalizedCode || g.code) === codeKey);
    if (idx === -1) {
      res.status(404).json({ error: 'Gift code not found.' });
      return;
    }
    const gc = db.giftCodes[idx];
    const bound = normalizePhone(gc.normalizedPhone || gc.boundPhone);
    if (bound && bound !== phone) {
      res.status(403).json({ error: 'This gift code is bound to a different phone number.' });
      return;
    }
    const claimed = Array.isArray(gc.claimedByPhones) ? gc.claimedByPhones.map(normalizePhone) : [];
    if (claimed.includes(phone)) {
      res.status(409).json({ error: 'Already claimed by this phone number.' });
      return;
    }
    const maxUses = Number(gc.maxUses) || 1;
    if (claimed.length >= maxUses || gc.active === false) {
      res.status(409).json({ error: 'Gift code has reached maximum uses.' });
      return;
    }
    const nextClaimed = [...claimed, phone];
    db.giftCodes[idx] = {
      ...gc,
      claimedByPhones: nextClaimed,
      usedCount: nextClaimed.length,
      active: nextClaimed.length < maxUses,
    };
    await saveDbAsync(db);
    res.json({ ok: true, amount: Number(gc.amount) || 0, entry: db.giftCodes[idx] });
  }));

  // ── Unlock Codes (TL, NR, WS) ────────────────────────────────────────────
  app.get('/api/unlock-codes', requireAdminAuth, wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    res.json({ unlockCodes: db.unlockCodes });
  }));

  app.post('/api/unlock-codes/generate', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const entry = sanitizeRecord(req.body);
    const normCode = normalizeCodeKey(entry.normalizedCode || entry.code);
    const normPhone = normalizePhone(entry.normalizedPhone || entry.phone);
    if (!normCode || !normPhone) {
      res.status(400).json({ error: 'Phone-bound code and phone number are required.' });
      return;
    }
    const db = await loadDbAsync();
    entry.normalizedCode = normCode;
    entry.normalizedPhone = normPhone;
    entry.id = typeof entry.id === 'string' && entry.id ? entry.id : `ul_${Date.now()}`;
    entry.createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : Date.now();
    db.unlockCodes = [
      entry,
      ...db.unlockCodes.filter((c) => normalizeCodeKey(c.normalizedCode || c.code) !== normCode),
    ].slice(0, 500);
    await saveDbAsync(db);
    res.json({ ok: true, entry });
  }));

  app.post('/api/unlock-codes/redeem', wrapAsync(async (req: Request, res: Response) => {
    const normCode = normalizeCodeKey(req.body?.code);
    if (!normCode) {
      res.status(400).json({ error: 'Code is required.' });
      return;
    }
    const db = await loadDbAsync();
    if (!db.usedCodes.includes(normCode)) {
      db.usedCodes = [normCode, ...db.usedCodes].slice(0, 5000);
    }
    db.unlockCodes = db.unlockCodes.map((c) =>
      normalizeCodeKey(c.normalizedCode || c.code) === normCode ? { ...c, usedAt: Date.now() } : c
    );
    await saveDbAsync(db);
    res.json({ ok: true });
  }));

  // ── Order Completion Codes (ORD) ─────────────────────────────────────────
  app.get('/api/order-codes', requireAdminAuth, wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    res.json({ orderCodes: db.orderCodes });
  }));

  app.post('/api/order-codes/generate', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const entry = sanitizeRecord(req.body);
    const normCode = normalizeCodeKey(entry.normalizedCode || entry.code);
    const normPhone = normalizePhone(entry.normalizedPhone || entry.phone);
    if (!normCode || !normPhone) {
      res.status(400).json({ error: 'Phone-bound order code and phone number are required.' });
      return;
    }
    const db = await loadDbAsync();
    entry.normalizedCode = normCode;
    entry.normalizedPhone = normPhone;
    entry.id = typeof entry.id === 'string' && entry.id ? entry.id : `ord_${Date.now()}`;
    entry.createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : Date.now();
    db.orderCodes = [
      entry,
      ...db.orderCodes.filter((c) => normalizeCodeKey(c.normalizedCode || c.code) !== normCode),
    ].slice(0, 500);
    await saveDbAsync(db);
    res.json({ ok: true, entry });
  }));

  app.post('/api/order-codes/redeem', wrapAsync(async (req: Request, res: Response) => {
    const normCode = normalizeCodeKey(req.body?.code);
    if (!normCode) {
      res.status(400).json({ error: 'Code is required.' });
      return;
    }
    const db = await loadDbAsync();
    if (!db.usedCodes.includes(normCode)) {
      db.usedCodes = [normCode, ...db.usedCodes].slice(0, 5000);
    }
    db.orderCodes = db.orderCodes.map((c) =>
      normalizeCodeKey(c.normalizedCode || c.code) === normCode ? { ...c, usedAt: Date.now() } : c
    );
    await saveDbAsync(db);
    res.json({ ok: true });
  }));

  // ── Users Sync ───────────────────────────────────────────────────────────
  app.get('/api/users', requireAdminAuth, wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    res.json({ users: db.users });
  }));

  app.post('/api/users', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const body = sanitizeRecord(req.body, 60);
    const id = String(body.id || body.phone || '');
    if (!id) {
      res.status(400).json({ error: 'User id or phone required.' });
      return;
    }
    // Strip raw password before storing server snapshot
    delete body.password;
    const db = await loadDbAsync();
    const idx = db.users.findIndex((u) => String(u.id) === id);
    if (idx >= 0) db.users[idx] = { ...db.users[idx], ...body, updatedAt: Date.now() };
    else db.users.unshift({ ...body, id, updatedAt: Date.now() });
    db.users = db.users.slice(0, 2000);
    await saveDbAsync(db);
    res.json({ ok: true });
  }));

  app.patch('/api/users/:id', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const patch = sanitizeRecord(req.body, 60);
    delete patch.password;
    const db = await loadDbAsync();
    const idx = db.users.findIndex((u) => String(u.id) === id);
    if (idx >= 0) {
      db.users[idx] = { ...db.users[idx], ...patch, updatedAt: Date.now() };
    } else {
      db.users.unshift({ id, ...patch, updatedAt: Date.now() });
    }
    await saveDbAsync(db);
    res.json({ ok: true });
  }));

  app.delete('/api/users/:id', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const db = await loadDbAsync();
    db.users = db.users.filter((u) => String(u.id) !== id);
    await saveDbAsync(db);
    res.json({ ok: true });
  }));

  // ── Audit Logs ───────────────────────────────────────────────────────────
  app.get('/api/audit-logs', requireAdminAuth, wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    res.json({ logs: db.auditLogs });
  }));

  app.post('/api/audit-logs', wrapAsync(async (req: Request, res: Response) => {
    const entry = sanitizeRecord(req.body, 20);
    if (!entry.actionType || !entry.description) {
      res.status(400).json({ error: 'actionType and description are required.' });
      return;
    }
    const db = await loadDbAsync();
    const full = {
      ...entry,
      id: typeof entry.id === 'string' && entry.id ? entry.id : `aud_${Date.now()}`,
      timestamp: typeof entry.timestamp === 'number' ? entry.timestamp : Date.now(),
    };
    db.auditLogs = [full, ...db.auditLogs].slice(0, 1000);
    await saveDbAsync(db);
    res.json({ ok: true, entry: full });
  }));

  // ── System Config ────────────────────────────────────────────────────────
  app.get('/api/system-config', wrapAsync(async (_req: Request, res: Response) => {
    const db = await loadDbAsync();
    res.json({ config: db.systemConfig });
  }));

  app.post('/api/system-config', requireAdminAuth, wrapAsync(async (req: Request, res: Response) => {
    const config = sanitizeRecord(req.body, 25);
    const db = await loadDbAsync();
    db.systemConfig = { ...db.systemConfig, ...config, updatedAt: Date.now() };
    await saveDbAsync(db);
    res.json({ ok: true, config: db.systemConfig });
  }));
}
