/**
 * Offline Cryptographic Verification & Administration Engine
 * Pure-JS synchronous SHA-256 + Base36 (works offline in WebViews, HTTP, HTTPS, and Node).
 */

export const FIXED_EPOCH_SECONDS = 1767225600; // Jan 1, 2026 00:00:00 UTC
export const MOD_36_5 = 60466176n; // 36^5
export const PRIMARY_ADMIN_PHONE = '0926193920';
export const PRIMARY_ADMIN_NORM = '926193920';

const RECHARGE_SALT = 'EARNOVA_RECHARGE_V1_2026';
const UNLOCK_SALT = 'EARNOVA_UNLOCK_V1_2026';
const REJECT_SALT = 'EARNOVA_REJECT_V1_2026';

// Storage keys
export const STORAGE_KEYS = {
  USED_CODES: 'earnova_used_codes_v1',
  GENERATED_CODES: 'earnova_generated_codes_v1',
  GIFT_CODES: 'earnova_gift_codes_v1',
  UNLOCK_CODES: 'earnova_unlock_codes_v1',
  AUDIT_LOGS: 'earnova_audit_logs_v1',
  SAVED_PHONES: 'admin_saved_phones_v1',
  ADMIN_GATE_HASH: 'earnova_admin_gate_hash_v1',
  SYSTEM_CONFIG: 'earnova_system_config_v1',
  PAID_WITHDRAWAL_ORDERS: 'earnova_paid_withdrawal_orders_v1',
} as const;

export type UnlockPrefix = 'TL' | 'NR' | 'ORD' | 'WS';
export type CodeStatus = 'ACTIVE' | 'USED' | 'EXPIRED';
export type AmountCodeKind = 'recharge' | 'withdrawal';

export interface GeneratedCodeEntry {
  id: string;
  code: string;
  normalizedCode: string;
  kind: AmountCodeKind;
  action?: 'approve' | 'reject';
  phone: string;
  normalizedPhone: string;
  amount: number;
  taxAmount?: number;
  ref: string;
  normalizedRef: string;
  expiryUnix: number;
  expiryMinutesSinceEpoch: number;
  createdAt: number;
  usedAt?: number;
  usedByPhone?: string;
  txId?: string;
  notes?: string;
}

export interface IssuedGiftCode {
  id: string;
  code: string;
  normalizedCode: string;
  amount: number;
  boundPhone?: string;
  normalizedPhone?: string;
  maxUses: number;
  usedCount: number;
  claimedByPhones: string[];
  expiryUnix?: number;
  createdAt: number;
  createdBy?: string;
  note?: string;
  active: boolean;
}

export interface IssuedUnlockCode {
  id: string;
  code: string;
  normalizedCode: string;
  prefix: UnlockPrefix;
  phone: string;
  normalizedPhone: string;
  extraParam: string;
  expiryUnix: number;
  expiryMinutesSinceEpoch: number;
  createdAt: number;
  usedAt?: number;
  reason?: string;
}

export interface AuditLogEntry {
  id: string;
  userId?: string;
  phone?: string;
  normalizedPhone?: string;
  actionType: string;
  description: string;
  timestamp: number;
  actor?: string;
  metadata?: Record<string, unknown>;
}

export interface SavedPhoneEntry {
  phone: string;
  normalizedPhone: string;
  label?: string;
  lastUsedAt: number;
  manual?: boolean;
}

export interface ReceivingBankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  instructions?: string;
  active: boolean;
  type: 'bank' | 'wallet';
}

export interface SystemConfigData {
  receivingAccounts: ReceivingBankAccount[];
  scalingMultiplier: number;
  productOrderCosts: Record<string, number>;
  brandName: string;
  brandLogoUrl?: string;
  brandMonogram?: string;
  supportHandle?: string;
  telegramSupport1Url?: string;
  telegramSupport2Url?: string;
  telegramChannelUrl?: string;
  updatedAt: number;
}

// ============================================================================
// Pure-JS Synchronous SHA-256 (UTF-8 safe, zero dependencies)
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(message: string): string {
  const bytes = utf8Bytes(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

export function sha256Pin(pin: string): string {
  return sha256Hex(`EARNOVA_ADMIN_GATE:${pin.trim()}`);
}

// ============================================================================
// Phone & Reference Normalization
// ============================================================================

export function normalizePhoneDigits(phone: string | undefined | null): string {
  if (!phone) return '';
  let digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  // Handle international 00 prefix
  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }
  // Strip common country codes: 251 (ET), 254 (KE), 234 (NG), 44 (UK), 1 (US/CA)
  if (digits.startsWith('251') && digits.length >= 11) {
    digits = digits.slice(3);
  } else if (digits.startsWith('254') && digits.length >= 11) {
    digits = digits.slice(3);
  } else if (digits.startsWith('234') && digits.length >= 12) {
    digits = digits.slice(3);
  } else if (digits.startsWith('44') && digits.length >= 11) {
    digits = digits.slice(2);
  } else if (digits.startsWith('1') && digits.length === 11) {
    digits = digits.slice(1);
  }
  // Strip leading zeroes so +251910324589, 251910324589, 0910324589 all match identically
  digits = digits.replace(/^0+/, '');
  return digits;
}

export function isAdminExemptPhone(phone: string | undefined | null): boolean {
  const norm = normalizePhoneDigits(phone);
  return norm === PRIMARY_ADMIN_NORM;
}

export function isForbiddenUniversalPhone(phone: string | undefined | null): boolean {
  const raw = String(phone || '').trim().toUpperCase();
  if (!raw || raw === 'ALL' || raw === 'ANY' || raw === 'GLOBAL' || raw === '*' || raw === 'UNIVERSAL') {
    return true;
  }
  const norm = normalizePhoneDigits(raw);
  return norm.length < 7;
}

export function formatPhoneDisplay(phone: string | undefined | null): string {
  const norm = normalizePhoneDigits(phone);
  if (!norm) return String(phone || '').trim();
  if (norm.length === 9 && (norm.startsWith('9') || norm.startsWith('7'))) {
    return `0${norm}`;
  }
  return String(phone || '').trim() || norm;
}

export function normalizePaymentRef(ref: string | undefined | null): string {
  if (!ref) return '';
  return String(ref).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeCodeKey(code: string | undefined | null): string {
  if (!code) return '';
  return String(code).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatCode5x5(raw10: string): string {
  const clean = normalizeCodeKey(raw10).slice(0, 10);
  if (clean.length <= 5) return clean;
  return `${clean.slice(0, 5)}-${clean.slice(5, 10)}`;
}

// ============================================================================
// Base36 Expiry & Signature Helpers
// ============================================================================

export function getCurrentMinutesSinceEpoch(nowMs: number = Date.now()): number {
  return Math.max(0, Math.floor(nowMs / 1000 - FIXED_EPOCH_SECONDS) / 60);
}

export function encodeExpiryMinutes(expiryMinutesSinceEpoch: number): string {
  const clamped = Math.max(0, Math.min(Number(MOD_36_5) - 1, Math.floor(expiryMinutesSinceEpoch)));
  return clamped.toString(36).toUpperCase().padStart(5, '0');
}

export function decodeExpiryMinutes(expiryBase36: string): number {
  const clean = expiryBase36.trim().toUpperCase();
  if (!/^[0-9A-Z]{5}$/.test(clean)) return -1;
  const parsed = parseInt(clean, 36);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : -1;
}

export function expiryMinutesToUnix(expiryMinutesSinceEpoch: number): number {
  return FIXED_EPOCH_SECONDS + expiryMinutesSinceEpoch * 60;
}

export function signPayload(payload: string): string {
  const hex = sha256Hex(payload);
  const sigNum = BigInt('0x' + hex) % MOD_36_5;
  return sigNum.toString(36).toUpperCase().padStart(5, '0');
}

// ============================================================================
// Typo Tolerance (0/O, 1/I/L, Z/2, S/5, B/8, G/6)
// ============================================================================

const LOOKALIKE_GROUPS: Record<string, string[]> = {
  '0': ['0', 'O'],
  O: ['O', '0'],
  '1': ['1', 'I', 'L'],
  I: ['I', '1', 'L'],
  L: ['L', '1', 'I'],
  Z: ['Z', '2'],
  '2': ['2', 'Z'],
  S: ['S', '5'],
  '5': ['5', 'S'],
  B: ['B', '8'],
  '8': ['8', 'B'],
  G: ['G', '6'],
  '6': ['6', 'G'],
};

const CANONICAL_DIGITS_MAP: Record<string, string> = {
  O: '0',
  I: '1',
  L: '1',
  Z: '2',
  S: '5',
  B: '8',
  G: '6',
};

const CANONICAL_LETTERS_MAP: Record<string, string> = {
  '0': 'O',
  '1': 'I',
  '2': 'Z',
  '5': 'S',
  '8': 'B',
  '6': 'G',
};

function generateTypoCandidates(raw10: string, maxCandidates: number = 512): string[] {
  const base = raw10.toUpperCase();
  const seen = new Set<string>();
  const ordered: string[] = [];

  const push = (s: string) => {
    if (!seen.has(s) && seen.size < maxCandidates) {
      seen.add(s);
      ordered.push(s);
    }
  };

  // 1. Exact
  push(base);
  // 2. All ambiguous -> digits or letters
  push(base.replace(/[OILZSBG]/g, (ch) => CANONICAL_DIGITS_MAP[ch] || ch));
  push(base.replace(/[012586]/g, (ch) => CANONICAL_LETTERS_MAP[ch] || ch));

  // 3. Breadth-first single- and multi-position variations capped safely
  const ambigPositions: number[] = [];
  for (let i = 0; i < base.length; i++) {
    if (LOOKALIKE_GROUPS[base[i]]) ambigPositions.push(i);
  }

  // Try all 1-char swaps first
  for (const pos of ambigPositions) {
    for (const alt of LOOKALIKE_GROUPS[base[pos]]) {
      if (alt === base[pos]) continue;
      push(base.slice(0, pos) + alt + base.slice(pos + 1));
    }
  }

  // If ambiguous positions <= 8, expand combinations up to maxCandidates
  if (ambigPositions.length > 1) {
    let idx = 0;
    while (idx < ordered.length && seen.size < maxCandidates) {
      const curr = ordered[idx++];
      for (const pos of ambigPositions) {
        const opts = LOOKALIKE_GROUPS[curr[pos]];
        if (!opts) continue;
        for (const alt of opts) {
          if (alt === curr[pos]) continue;
          push(curr.slice(0, pos) + alt + curr.slice(pos + 1));
          if (seen.size >= maxCandidates) break;
        }
        if (seen.size >= maxCandidates) break;
      }
    }
  }

  return ordered;
}

// ============================================================================
// Family 1: Recharge / Withdrawal Release Codes (XXXXX-XXXXX)
// ============================================================================

export interface GenerateAmountCodeParams {
  phone: string;
  amount: number;
  ref: string;
  expiryMinutes?: number; // duration in minutes from now (default 24h = 1440)
  nowMs?: number;
}

export interface SignedAmountCodeResult {
  code: string;
  normalizedCode: string;
  expiryMinutesSinceEpoch: number;
  expiryUnix: number;
  normalizedPhone: string;
  normalizedRef: string;
  roundedAmount: number;
}

export function generateSignedAmountCode(params: GenerateAmountCodeParams): SignedAmountCodeResult {
  const normPhone = normalizePhoneDigits(params.phone);
  if (!normPhone || normPhone.length < 7) {
    throw new Error('Please provide a valid user phone number.');
  }
  const roundedAmount = Math.round(Number(params.amount) || 0);
  if (roundedAmount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  const normRef = normalizePaymentRef(params.ref);
  if (!normRef) {
    throw new Error('Payment reference / FT code is required.');
  }
  const durationMin = Math.max(1, Math.round(params.expiryMinutes ?? 1440));
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const expiryMinutesSinceEpoch = Math.floor((nowSec - FIXED_EPOCH_SECONDS) / 60) + durationMin;
  const expiryPart = encodeExpiryMinutes(expiryMinutesSinceEpoch);
  const payload = `${normPhone}:${roundedAmount}:${normRef}:${expiryMinutesSinceEpoch}:${RECHARGE_SALT}`;
  const sigPart = signPayload(payload);
  const normalizedCode = `${expiryPart}${sigPart}`;
  return {
    code: `${expiryPart}-${sigPart}`,
    normalizedCode,
    expiryMinutesSinceEpoch,
    expiryUnix: expiryMinutesToUnix(expiryMinutesSinceEpoch),
    normalizedPhone: normPhone,
    normalizedRef: normRef,
    roundedAmount,
  };
}

export interface VerifyAmountCodeParams {
  code: string;
  phone: string;
  amount: number;
  ref: string;
  usedCodes?: string[];
  nowMs?: number;
}

export interface VerifyCodeResult {
  valid: boolean;
  reason?: string;
  errorType?: 'FORMAT' | 'USED' | 'EXPIRED' | 'SIGNATURE' | 'PHONE_BINDING';
  matchedCode?: string;
  formattedCode?: string;
  expiryUnix?: number;
}

export function verifySignedAmountCode(params: VerifyAmountCodeParams): VerifyCodeResult {
  const clean = normalizeCodeKey(params.code);
  if (clean.length !== 10 || !/^[0-9A-Z]{10}$/.test(clean)) {
    return { valid: false, errorType: 'FORMAT', reason: 'Code must be 10 characters (XXXXX-XXXXX).' };
  }

  const normPhone = normalizePhoneDigits(params.phone);
  const roundedAmount = Math.round(Number(params.amount) || 0);
  const normRef = normalizePaymentRef(params.ref);
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const usedSet = new Set((params.usedCodes ?? getUsedCodes()).map((c) => normalizeCodeKey(c)));

  const candidates = generateTypoCandidates(clean);
  let matchedCandidate: string | null = null;
  let matchedExpiryUnix = 0;

  for (const cand of candidates) {
    const expiryPart = cand.slice(0, 5);
    const sigPart = cand.slice(5, 10);
    const expMin = decodeExpiryMinutes(expiryPart);
    if (expMin < 0) continue;
    const payload = `${normPhone}:${roundedAmount}:${normRef}:${expMin}:${RECHARGE_SALT}`;
    const expectedSig = signPayload(payload);
    if (expectedSig === sigPart) {
      matchedCandidate = cand;
      matchedExpiryUnix = expiryMinutesToUnix(expMin);
      break;
    }
  }

  if (!matchedCandidate) {
    // Also check if the raw exact code was already redeemed
    if (usedSet.has(clean)) {
      return { valid: false, errorType: 'USED', reason: 'This verification code has already been used.' };
    }
    return {
      valid: false,
      errorType: 'SIGNATURE',
      reason: 'Invalid code or mismatch with phone, amount, or reference.',
    };
  }

  if (usedSet.has(matchedCandidate)) {
    return { valid: false, errorType: 'USED', reason: 'This verification code has already been used.' };
  }

  if (nowSec > matchedExpiryUnix) {
    return {
      valid: false,
      errorType: 'EXPIRED',
      reason: 'This verification code has expired. Please request a new code.',
      expiryUnix: matchedExpiryUnix,
    };
  }

  return {
    valid: true,
    matchedCode: matchedCandidate,
    formattedCode: formatCode5x5(matchedCandidate),
    expiryUnix: matchedExpiryUnix,
  };
}

// ============================================================================
// Family 1B: Rejection Codes (RJ-XXXXX-XXXXX) for Deposits & Withdrawals
// ============================================================================

export function isRejectCodeInput(rawCode: string): boolean {
  const clean = normalizeCodeKey(rawCode);
  return clean.startsWith('RJ') && clean.length >= 10;
}

export interface GenerateRejectCodeParams {
  phone: string;
  amount: number;
  ref: string;
  kind: AmountCodeKind;
  expiryMinutes?: number;
  nowMs?: number;
}

export function generateSignedRejectCode(params: GenerateRejectCodeParams): SignedAmountCodeResult {
  const normPhone = normalizePhoneDigits(params.phone);
  if (!normPhone || normPhone.length < 7) {
    throw new Error('Please provide a valid user phone number.');
  }
  const roundedAmount = Math.round(Number(params.amount) || 0);
  if (roundedAmount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  const normRef = normalizePaymentRef(params.ref);
  if (!normRef) {
    throw new Error('Payment reference / order ref is required.');
  }
  const durationMin = Math.max(1, Math.round(params.expiryMinutes ?? 1440));
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const expiryMinutesSinceEpoch = Math.floor((nowSec - FIXED_EPOCH_SECONDS) / 60) + durationMin;
  const expiryPart = encodeExpiryMinutes(expiryMinutesSinceEpoch);
  const payload = `${normPhone}:${roundedAmount}:${normRef}:${params.kind}:${expiryMinutesSinceEpoch}:${REJECT_SALT}`;
  const sigPart = signPayload(payload);
  const normalizedCode = `RJ${expiryPart}${sigPart}`;
  return {
    code: `RJ-${expiryPart}-${sigPart}`,
    normalizedCode,
    expiryMinutesSinceEpoch,
    expiryUnix: expiryMinutesToUnix(expiryMinutesSinceEpoch),
    normalizedPhone: normPhone,
    normalizedRef: normRef,
    roundedAmount,
  };
}

export interface VerifyRejectCodeParams {
  code: string;
  phone: string;
  amount: number;
  ref: string;
  kind: AmountCodeKind;
  usedCodes?: string[];
  nowMs?: number;
}

export function verifySignedRejectCode(params: VerifyRejectCodeParams): VerifyCodeResult {
  const clean = normalizeCodeKey(params.code);
  if (!clean.startsWith('RJ') || clean.length !== 12 || !/^RJ[0-9A-Z]{10}$/.test(clean)) {
    return { valid: false, errorType: 'FORMAT', reason: 'Reject code must follow format RJ-XXXXX-XXXXX.' };
  }

  const body = clean.slice(2);
  const normPhone = normalizePhoneDigits(params.phone);
  const roundedAmount = Math.round(Number(params.amount) || 0);
  const normRef = normalizePaymentRef(params.ref);
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const usedSet = new Set((params.usedCodes ?? getUsedCodes()).map((c) => normalizeCodeKey(c)));

  const candidates = generateTypoCandidates(body);
  let matchedCandidate: string | null = null;
  let matchedExpiryUnix = 0;

  for (const cand of candidates) {
    const expiryPart = cand.slice(0, 5);
    const sigPart = cand.slice(5, 10);
    const expMin = decodeExpiryMinutes(expiryPart);
    if (expMin < 0) continue;
    const payload = `${normPhone}:${roundedAmount}:${normRef}:${params.kind}:${expMin}:${REJECT_SALT}`;
    const expectedSig = signPayload(payload);
    if (expectedSig === sigPart) {
      matchedCandidate = `RJ${cand}`;
      matchedExpiryUnix = expiryMinutesToUnix(expMin);
      break;
    }
  }

  if (!matchedCandidate) {
    if (usedSet.has(clean)) {
      return { valid: false, errorType: 'USED', reason: 'This reject code has already been used.' };
    }
    return {
      valid: false,
      errorType: 'SIGNATURE',
      reason: 'Invalid reject code or mismatch with phone, amount, or reference.',
    };
  }

  if (usedSet.has(matchedCandidate)) {
    return { valid: false, errorType: 'USED', reason: 'This reject code has already been used.' };
  }

  if (nowSec > matchedExpiryUnix) {
    return {
      valid: false,
      errorType: 'EXPIRED',
      reason: 'This reject code has expired. Please request a new code.',
      expiryUnix: matchedExpiryUnix,
    };
  }

  return {
    valid: true,
    matchedCode: matchedCandidate,
    formattedCode: `RJ-${matchedCandidate.slice(2, 7)}-${matchedCandidate.slice(7, 12)}`,
    expiryUnix: matchedExpiryUnix,
  };
}

// ============================================================================
// Family 2: Phone-Bound Unlock / Action Codes (PREFIX-XXXXXXXXXX)
// ============================================================================

export interface GenerateUnlockCodeParams {
  phone: string;
  prefix: UnlockPrefix;
  expiryMinutes?: number;
  extraParam?: string;
  nowMs?: number;
}

export interface SignedUnlockCodeResult {
  code: string;
  normalizedCode: string;
  prefix: UnlockPrefix;
  normalizedPhone: string;
  extraParam: string;
  expiryMinutesSinceEpoch: number;
  expiryUnix: number;
}

export function generateUnlockCode(params: GenerateUnlockCodeParams): SignedUnlockCodeResult {
  if (isForbiddenUniversalPhone(params.phone)) {
    throw new Error('Universal or ALL codes are not allowed. Bind every code to a specific phone number.');
  }
  const normPhone = normalizePhoneDigits(params.phone);
  const prefix = params.prefix;
  const extraParam = String(params.extraParam ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const durationMin = Math.max(1, Math.round(params.expiryMinutes ?? 1440));
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const expiryMinutesSinceEpoch = Math.floor((nowSec - FIXED_EPOCH_SECONDS) / 60) + durationMin;
  const expiryPart = encodeExpiryMinutes(expiryMinutesSinceEpoch);
  const payload = `${normPhone}:${prefix}:${expiryMinutesSinceEpoch}:${extraParam}:${UNLOCK_SALT}`;
  const sigPart = signPayload(payload);
  const body10 = `${expiryPart}${sigPart}`;
  return {
    code: `${prefix}-${body10}`,
    normalizedCode: `${prefix}${body10}`,
    prefix,
    normalizedPhone: normPhone,
    extraParam,
    expiryMinutesSinceEpoch,
    expiryUnix: expiryMinutesToUnix(expiryMinutesSinceEpoch),
  };
}

export interface VerifyUnlockCodeParams {
  code: string;
  phone: string;
  prefix: UnlockPrefix;
  extraParam?: string;
  usedCodes?: string[];
  nowMs?: number;
}

export function verifyUnlockCode(params: VerifyUnlockCodeParams): VerifyCodeResult {
  if (isForbiddenUniversalPhone(params.phone)) {
    return {
      valid: false,
      errorType: 'PHONE_BINDING',
      reason: 'A valid individual phone number is required to verify unlock codes.',
    };
  }
  const rawUpper = String(params.code || '').trim().toUpperCase().replace(/\s+/g, '');
  const prefixExpected = params.prefix.toUpperCase();
  const match = rawUpper.match(/^(TL|NR|ORD|WS)-?([0-9A-Z]{5})-?([0-9A-Z]{5})$/);
  if (!match) {
    return {
      valid: false,
      errorType: 'FORMAT',
      reason: `Code must match ${prefixExpected}-XXXXXXXXXX format.`,
    };
  }
  const [, codePrefix, p1, p2] = match;
  if (codePrefix !== prefixExpected) {
    return {
      valid: false,
      errorType: 'SIGNATURE',
      reason: `Expected a ${prefixExpected}- code, received ${codePrefix}-.`,
    };
  }

  const body10 = `${p1}${p2}`;
  const normPhone = normalizePhoneDigits(params.phone);
  const extraParam = String(params.extraParam ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const usedSet = new Set((params.usedCodes ?? getUsedCodes()).map((c) => normalizeCodeKey(c)));

  const candidates = generateTypoCandidates(body10);
  let matchedFullKey: string | null = null;
  let matchedExpiryUnix = 0;

  for (const cand of candidates) {
    const expMin = decodeExpiryMinutes(cand.slice(0, 5));
    if (expMin < 0) continue;
    const payload = `${normPhone}:${prefixExpected}:${expMin}:${extraParam}:${UNLOCK_SALT}`;
    const expectedSig = signPayload(payload);
    if (expectedSig === cand.slice(5, 10)) {
      matchedFullKey = `${prefixExpected}${cand}`;
      matchedExpiryUnix = expiryMinutesToUnix(expMin);
      break;
    }
  }

  if (!matchedFullKey) {
    const exactKey = `${prefixExpected}${body10}`;
    if (usedSet.has(exactKey)) {
      return { valid: false, errorType: 'USED', reason: 'This unlock code has already been used.' };
    }
    return {
      valid: false,
      errorType: 'PHONE_BINDING',
      reason: 'Code signature does not match this phone number or requested action.',
    };
  }

  if (usedSet.has(matchedFullKey)) {
    return { valid: false, errorType: 'USED', reason: 'This unlock code has already been used.' };
  }

  if (nowSec > matchedExpiryUnix) {
    return {
      valid: false,
      errorType: 'EXPIRED',
      reason: 'This unlock code has expired.',
      expiryUnix: matchedExpiryUnix,
    };
  }

  return {
    valid: true,
    matchedCode: matchedFullKey,
    formattedCode: `${prefixExpected}-${matchedFullKey.slice(prefixExpected.length)}`,
    expiryUnix: matchedExpiryUnix,
  };
}

// ============================================================================
// LocalStorage Helpers (safe in SSR/Node tests where localStorage is undefined)
// ============================================================================

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function getUsedCodes(): string[] {
  const arr = readJson<string[]>(STORAGE_KEYS.USED_CODES, []);
  return Array.isArray(arr) ? arr : [];
}

export function markCodeUsed(code: string): string[] {
  const key = normalizeCodeKey(code);
  const current = new Set(getUsedCodes().map(normalizeCodeKey));
  if (key) current.add(key);
  const next = Array.from(current);
  writeJson(STORAGE_KEYS.USED_CODES, next);
  return next;
}

export function mergeUsedCodes(codes: string[]): string[] {
  const current = new Set(getUsedCodes().map(normalizeCodeKey));
  for (const c of codes) {
    const k = normalizeCodeKey(c);
    if (k) current.add(k);
  }
  const next = Array.from(current);
  writeJson(STORAGE_KEYS.USED_CODES, next);
  return next;
}

export function getCodeLedger(): GeneratedCodeEntry[] {
  const arr = readJson<GeneratedCodeEntry[]>(STORAGE_KEYS.GENERATED_CODES, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveCodeToLedger(entry: GeneratedCodeEntry): GeneratedCodeEntry[] {
  const list = getCodeLedger().filter((e) => e.id !== entry.id && e.normalizedCode !== entry.normalizedCode);
  const next = [entry, ...list].slice(0, 500);
  writeJson(STORAGE_KEYS.GENERATED_CODES, next);
  return next;
}

export function markLedgerCodeUsed(code: string, usedByPhone?: string): GeneratedCodeEntry[] {
  const key = normalizeCodeKey(code);
  const list = getCodeLedger().map((e) =>
    normalizeCodeKey(e.normalizedCode || e.code) === key
      ? { ...e, usedAt: Date.now(), usedByPhone: usedByPhone || e.usedByPhone }
      : e
  );
  writeJson(STORAGE_KEYS.GENERATED_CODES, list);
  return list;
}

export function getCodeStatus(
  entry: { normalizedCode?: string; code?: string; expiryUnix?: number; usedAt?: number },
  usedCodes?: string[]
): CodeStatus {
  const usedSet = new Set((usedCodes ?? getUsedCodes()).map(normalizeCodeKey));
  const key = normalizeCodeKey(entry.normalizedCode || entry.code || '');
  if (entry.usedAt || (key && usedSet.has(key))) return 'USED';
  if (entry.expiryUnix && Math.floor(Date.now() / 1000) > entry.expiryUnix) return 'EXPIRED';
  return 'ACTIVE';
}

// Unlock Codes Ledger
export function getUnlockCodes(): IssuedUnlockCode[] {
  const arr = readJson<IssuedUnlockCode[]>(STORAGE_KEYS.UNLOCK_CODES, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveUnlockCode(entry: IssuedUnlockCode): IssuedUnlockCode[] {
  const list = getUnlockCodes().filter((e) => e.id !== entry.id && e.normalizedCode !== entry.normalizedCode);
  const next = [entry, ...list].slice(0, 500);
  writeJson(STORAGE_KEYS.UNLOCK_CODES, next);
  return next;
}

export function markUnlockCodeUsed(code: string): IssuedUnlockCode[] {
  const key = normalizeCodeKey(code);
  const list = getUnlockCodes().map((e) =>
    normalizeCodeKey(e.normalizedCode || e.code) === key ? { ...e, usedAt: Date.now() } : e
  );
  writeJson(STORAGE_KEYS.UNLOCK_CODES, list);
  return list;
}

// Gift Codes Ledger
export function getIssuedGiftCodes(): IssuedGiftCode[] {
  const arr = readJson<IssuedGiftCode[]>(STORAGE_KEYS.GIFT_CODES, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveIssuedGiftCode(entry: IssuedGiftCode): IssuedGiftCode[] {
  const list = getIssuedGiftCodes().filter((e) => e.id !== entry.id && e.normalizedCode !== entry.normalizedCode);
  const next = [entry, ...list].slice(0, 500);
  writeJson(STORAGE_KEYS.GIFT_CODES, next);
  return next;
}

export function removeIssuedGiftCode(idOrCode: string): IssuedGiftCode[] {
  const target = normalizeCodeKey(idOrCode);
  const next = getIssuedGiftCodes().filter((e) => e.id !== idOrCode && normalizeCodeKey(e.code) !== target);
  writeJson(STORAGE_KEYS.GIFT_CODES, next);
  return next;
}

export function markGiftCodeClaimed(code: string, phone: string): IssuedGiftCode[] {
  const key = normalizeCodeKey(code);
  const normPhone = normalizePhoneDigits(phone);
  const next = getIssuedGiftCodes().map((e) => {
    if (normalizeCodeKey(e.code) !== key) return e;
    const claimed = new Set((e.claimedByPhones || []).map(normalizePhoneDigits));
    if (normPhone) claimed.add(normPhone);
    const usedCount = Math.max(e.usedCount + 1, claimed.size);
    return {
      ...e,
      claimedByPhones: Array.from(claimed),
      usedCount,
      active: usedCount >= e.maxUses ? false : e.active,
    };
  });
  writeJson(STORAGE_KEYS.GIFT_CODES, next);
  return next;
}

// Audit Ledger
export function getAuditLogs(): AuditLogEntry[] {
  const arr = readJson<AuditLogEntry[]>(STORAGE_KEYS.AUDIT_LOGS, []);
  return Array.isArray(arr) ? arr : [];
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: number }): AuditLogEntry {
  const full: AuditLogEntry = {
    id: entry.id || `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: entry.timestamp ?? Date.now(),
    userId: entry.userId,
    phone: entry.phone,
    normalizedPhone: entry.normalizedPhone || normalizePhoneDigits(entry.phone),
    actionType: entry.actionType,
    description: entry.description,
    actor: entry.actor || 'admin',
    metadata: entry.metadata,
  };
  const next = [full, ...getAuditLogs()].slice(0, 1000);
  writeJson(STORAGE_KEYS.AUDIT_LOGS, next);
  return full;
}

// Persistent Saved Phones
export function getSavedPhones(): SavedPhoneEntry[] {
  const arr = readJson<SavedPhoneEntry[]>(STORAGE_KEYS.SAVED_PHONES, []);
  return Array.isArray(arr) ? arr : [];
}

export function recordUsedPhone(phone: string, label?: string, manual?: boolean): SavedPhoneEntry[] {
  const norm = normalizePhoneDigits(phone);
  if (!norm || norm.length < 7) return getSavedPhones();
  const display = formatPhoneDisplay(phone);
  const existing = getSavedPhones();
  const prev = existing.find((e) => normalizePhoneDigits(e.normalizedPhone || e.phone) === norm);
  const filtered = existing.filter((e) => normalizePhoneDigits(e.normalizedPhone || e.phone) !== norm);
  const next: SavedPhoneEntry[] = [
    {
      phone: prev?.phone || display,
      normalizedPhone: norm,
      label: label || prev?.label,
      lastUsedAt: Date.now(),
      manual: manual ?? prev?.manual ?? false,
    },
    ...filtered,
  ].slice(0, 300);
  writeJson(STORAGE_KEYS.SAVED_PHONES, next);
  return next;
}

export function removeSavedPhone(phone: string): SavedPhoneEntry[] {
  const norm = normalizePhoneDigits(phone);
  const next = getSavedPhones().filter((e) => normalizePhoneDigits(e.normalizedPhone || e.phone) !== norm);
  writeJson(STORAGE_KEYS.SAVED_PHONES, next);
  return next;
}

// System Config (Receiving accounts, scaling multiplier, product costs, branding)
export const DEFAULT_SYSTEM_CONFIG: SystemConfigData = {
  receivingAccounts: [],
  scalingMultiplier: 1,
  productOrderCosts: {
    Intern: 0,
    JOB1: 800,
    JOB2: 2500,
    JOB3: 6500,
    JOB4: 17500,
    JOB5: 32000,
    JOB6: 67000,
    JOB7: 90000,
    JOB8: 150000,
    JOB9: 500000,
    JOB10: 1000000,
  },
  brandName: "Sunshine's Library",
  brandMonogram: 'SL',
  brandLogoUrl: '/pwa-192x192.png',
  supportHandle: '@Sunshines_Library_Support1',
  telegramSupport1Url: 'https://t.me/Sunshines_Library_Support1',
  telegramSupport2Url: 'https://t.me/Sunshines_Library_Support2',
  telegramChannelUrl: 'https://t.me/Sunshines_Library',
  updatedAt: 0,
};

export function getLocalSystemConfig(): SystemConfigData {
  const stored = readJson<Partial<SystemConfigData>>(STORAGE_KEYS.SYSTEM_CONFIG, {});
  return {
    ...DEFAULT_SYSTEM_CONFIG,
    ...stored,
    receivingAccounts: Array.isArray(stored.receivingAccounts) ? stored.receivingAccounts : [],
    productOrderCosts: {
      ...DEFAULT_SYSTEM_CONFIG.productOrderCosts,
      ...(stored.productOrderCosts || {}),
    },
  };
}

export function saveLocalSystemConfig(config: SystemConfigData): SystemConfigData {
  const next: SystemConfigData = { ...config, updatedAt: Date.now() };
  writeJson(STORAGE_KEYS.SYSTEM_CONFIG, next);
  return next;
}

// Offline Admin Gate local SHA-256 PIN check
export function getLocalAdminGateHash(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(STORAGE_KEYS.ADMIN_GATE_HASH) || '';
  } catch {
    return '';
  }
}

export function setLocalAdminGateHash(pinHash: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEYS.ADMIN_GATE_HASH, pinHash);
  } catch {
    // ignore
  }
}

export function formatExpiryRemaining(expiryUnix?: number): string {
  if (!expiryUnix) return 'No expiry';
  const diffSec = expiryUnix - Math.floor(Date.now() / 1000);
  if (diffSec <= 0) return 'Expired';
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m left`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ${Math.floor((diffSec % 3600) / 60)}m left`;
  return `${Math.floor(diffSec / 86400)}d ${Math.floor((diffSec % 86400) / 3600)}h left`;
}

export function formatExpiryDateTime(expiryUnix?: number): string {
  if (!expiryUnix) return '—';
  return new Date(expiryUnix * 1000).toLocaleString();
}

export const EXPIRY_PRESETS = [
  { label: '10 min', minutes: 10 },
  { label: '30 min', minutes: 30 },
  { label: '1 hr', minutes: 60 },
  { label: '24 hr', minutes: 1440 },
  { label: '7 days', minutes: 10080 },
] as const;

export function createRandomGiftCode(prefix: string = 'EO'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let body = '';
  for (let i = 0; i < 6; i++) {
    body += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}${body}`;
}

// ============================================================================
// Family 3: Withdrawal Order Codes (WD-ORD-<b64url>.<mac12>) — 30-min TTL
// ============================================================================

const WITHDRAW_ORDER_SALT = 'EARNOVA_WD_ORDER_V1_2026';
export const WITHDRAW_ORDER_PREFIX = 'W-';
export const WITHDRAW_ORDER_LEGACY_PREFIX = 'WD-ORD-';
export const WITHDRAW_ORDER_TTL_SECONDS = 30 * 60; // 30 minutes
export const WITHDRAW_VERIFY_TTL_MINUTES = 10; // 10 minutes

const BANK_TO_SHORT: Record<string, string> = {
  CBE: 'C',
  AWASH: 'A',
  DASHEN: 'D',
  TELEBIRR: 'T',
};

const SHORT_TO_BANK: Record<string, string> = {
  C: 'CBE',
  A: 'Awash',
  D: 'Dashen',
  T: 'Telebirr',
};

function encodeAccountCompact(acct: string): string {
  const clean = String(acct || '').replace(/\|/g, '').trim();
  if (/^[1-9]\d{5,23}$/.test(clean)) {
    try {
      return `~${BigInt(clean).toString(36).toUpperCase()}`;
    } catch {
      return clean.slice(0, 40);
    }
  }
  return clean.slice(0, 40);
}

function decodeAccountCompact(raw: string): string {
  const val = String(raw || '').trim();
  if (val.startsWith('~')) {
    try {
      const body = val.slice(1).toLowerCase();
      let num = 0n;
      for (const ch of body) {
        const digit = parseInt(ch, 36);
        if (Number.isNaN(digit)) return val;
        num = num * 36n + BigInt(digit);
      }
      return num.toString(10);
    } catch {
      return val;
    }
  }
  return val;
}

function encodePhoneCompact(normPhone: string): string {
  if (/^\d+$/.test(normPhone) && normPhone.length >= 6) {
    try {
      return BigInt(normPhone).toString(36).toUpperCase();
    } catch {
      return normPhone;
    }
  }
  return normPhone;
}

function decodePhoneCompact(raw: string): string {
  const val = String(raw || '').trim().toLowerCase();
  if (/^[0-9a-z]+$/.test(val) && /[a-z]/.test(val)) {
    try {
      let num = 0n;
      for (const ch of val) {
        const digit = parseInt(ch, 36);
        if (Number.isNaN(digit)) return raw;
        num = num * 36n + BigInt(digit);
      }
      return num.toString(10);
    } catch {
      return raw;
    }
  }
  return normalizePhoneDigits(raw);
}

function encodeUtf8Base64Url(input: string): string {
  const bytes = utf8Bytes(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeUtf8Base64Url(b64url: string): string {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder().decode(bytes);
    }
    return binary;
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

export interface GenerateWithdrawalOrderCodeParams {
  phone: string;
  fullName: string;
  bankName: string;
  accountNumber: string;
  wallet: 'INCOME' | 'PERSONAL';
  amount: number;
  feeAmount?: number;
  netAmount?: number;
  ref?: string;
  nowMs?: number;
  ttlSeconds?: number;
}

export interface WithdrawalOrderData {
  phone: string;
  normalizedPhone: string;
  fullName: string;
  bankName: string;
  accountNumber: string;
  wallet: 'INCOME' | 'PERSONAL';
  amount: number;
  feeAmount: number;
  netAmount: number;
  ref: string;
  issuedAtUnix: number;
  expiryUnix: number;
}

export interface GenerateWithdrawalOrderCodeResult {
  code: string;
  ref: string;
  expiryUnix: number;
  expiresAtMs: number;
  data: WithdrawalOrderData;
}

export function generateWithdrawalOrderCode(
  params: GenerateWithdrawalOrderCodeParams
): GenerateWithdrawalOrderCodeResult {
  const normPhone = normalizePhoneDigits(params.phone);
  const displayPhone = formatPhoneDisplay(params.phone) || normPhone;
  const wallet = params.wallet === 'PERSONAL' ? 'PERSONAL' : 'INCOME';
  const amount = Math.round((Number(params.amount) || 0) * 100) / 100;
  if (amount <= 0) {
    throw new Error('Withdrawal amount must be greater than zero.');
  }
  const feeRate = wallet === 'INCOME' ? 0.1 : 0;
  const feeAmount =
    params.feeAmount !== undefined
      ? Math.round(Number(params.feeAmount) * 100) / 100
      : Math.round(amount * feeRate * 100) / 100;
  const netAmount =
    params.netAmount !== undefined
      ? Math.round(Number(params.netAmount) * 100) / 100
      : Math.round((amount - feeAmount) * 100) / 100;

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const ttlSec = Math.max(60, Math.floor(params.ttlSeconds ?? WITHDRAW_ORDER_TTL_SECONDS));
  const expiryUnix = nowSec + ttlSec;

  const randSuffix = Math.floor(Math.random() * 1679616)
    .toString(36)
    .toUpperCase()
    .padStart(4, '0');
  const ref = normalizePaymentRef(params.ref) || `WD${String(nowSec).slice(-4)}${randSuffix}`;

  const cleanName = String(params.fullName || '').replace(/\|/g, ' ').trim().slice(0, 60);
  const cleanBank = String(params.bankName || '').replace(/\|/g, ' ').trim().slice(0, 32);
  const cleanAcct = String(params.accountNumber || '').replace(/\|/g, '').trim().slice(0, 40);

  const bankShort = BANK_TO_SHORT[cleanBank.toUpperCase()] || cleanBank;
  const acctCompact = encodeAccountCompact(cleanAcct);
  const phoneCompact = encodePhoneCompact(normPhone);
  const walletFlag = wallet === 'PERSONAL' ? 'P' : 'I';
  const amountCents36 = Math.round(amount * 100).toString(36).toUpperCase();
  const expOffset36 = Math.max(0, expiryUnix - FIXED_EPOCH_SECONDS).toString(36).toUpperCase();

  const packed = [
    cleanName,
    acctCompact,
    bankShort,
    phoneCompact,
    walletFlag,
    amountCents36,
    expOffset36,
    ref,
  ].join('|');

  const payloadB64 = encodeUtf8Base64Url(packed);
  const macHex = sha256Hex(`${payloadB64}:${WITHDRAW_ORDER_SALT}`);
  const mac = (BigInt('0x' + macHex.slice(0, 12)) % (36n ** 6n))
    .toString(36)
    .toUpperCase()
    .padStart(6, '0');
  const code = `${WITHDRAW_ORDER_PREFIX}${payloadB64}.${mac}`;

  return {
    code,
    ref,
    expiryUnix,
    expiresAtMs: expiryUnix * 1000,
    data: {
      phone: displayPhone,
      normalizedPhone: normPhone,
      fullName: cleanName,
      bankName: cleanBank,
      accountNumber: cleanAcct,
      wallet,
      amount,
      feeAmount,
      netAmount,
      ref,
      issuedAtUnix: nowSec,
      expiryUnix,
    },
  };
}

export function extractWithdrawalOrderCode(rawText: string | undefined | null): string | null {
  if (!rawText) return null;
  const str = String(rawText);
  // Check new compact W-<payload>.<mac6> first
  const compactMatch = str.match(/\bW-([A-Za-z0-9\-_]+)\.([0-9A-Za-z]{6})\b/);
  if (compactMatch) {
    return `${WITHDRAW_ORDER_PREFIX}${compactMatch[1]}.${compactMatch[2].toUpperCase()}`;
  }
  // Backward compatibility: legacy WD-ORD-<payload>.<mac12>
  const legacyMatch = str.match(/WD-ORD-([A-Za-z0-9\-_]+)\.([0-9A-Fa-f]{12})/);
  if (legacyMatch) {
    return `${WITHDRAW_ORDER_LEGACY_PREFIX}${legacyMatch[1]}.${legacyMatch[2].toUpperCase()}`;
  }
  return null;
}

export interface VerifyWithdrawalOrderCodeResult {
  valid: boolean;
  expired?: boolean;
  errorType?: 'FORMAT' | 'SIGNATURE' | 'EXPIRED';
  reason?: string;
  code?: string;
  data?: WithdrawalOrderData;
}

export function verifyWithdrawalOrderCode(
  rawInput: string,
  nowMs: number = Date.now()
): VerifyWithdrawalOrderCodeResult {
  const extracted = extractWithdrawalOrderCode(rawInput);
  if (!extracted) {
    return {
      valid: false,
      errorType: 'FORMAT',
      reason: 'Could not find a valid withdrawal order code (W-... or WD-ORD-...).',
    };
  }

  let data: WithdrawalOrderData;

  if (extracted.startsWith(WITHDRAW_ORDER_LEGACY_PREFIX)) {
    const body = extracted.slice(WITHDRAW_ORDER_LEGACY_PREFIX.length);
    const dotIdx = body.lastIndexOf('.');
    if (dotIdx <= 0) {
      return { valid: false, errorType: 'FORMAT', reason: 'Malformed withdrawal order code.' };
    }
    const payloadB64 = body.slice(0, dotIdx);
    const mac = body.slice(dotIdx + 1).toUpperCase();
    const expectedMac = sha256Hex(`${payloadB64}:${WITHDRAW_ORDER_SALT}`).slice(0, 12).toUpperCase();
    if (mac !== expectedMac) {
      return {
        valid: false,
        errorType: 'SIGNATURE',
        reason: 'Order code signature is invalid or was modified.',
      };
    }
    let parsed: any;
    try {
      parsed = JSON.parse(decodeUtf8Base64Url(payloadB64));
    } catch {
      return { valid: false, errorType: 'FORMAT', reason: 'Unable to read order code data.' };
    }
    const wallet: 'INCOME' | 'PERSONAL' = parsed.w === 'P' ? 'PERSONAL' : 'INCOME';
    const amount = Number(parsed.a) || 0;
    const feeAmount = Number(parsed.f) || 0;
    const netAmount = Number(parsed.n) || Math.round((amount - feeAmount) * 100) / 100;
    const normPhone = normalizePhoneDigits(String(parsed.p || ''));
    data = {
      phone: formatPhoneDisplay(normPhone) || String(parsed.p || ''),
      normalizedPhone: normPhone,
      fullName: String(parsed.fn || '').trim(),
      bankName: String(parsed.bn || '').trim(),
      accountNumber: String(parsed.ac || '').trim(),
      wallet,
      amount,
      feeAmount,
      netAmount,
      ref: normalizePaymentRef(String(parsed.r || '')),
      issuedAtUnix: Number(parsed.i) || 0,
      expiryUnix: Number(parsed.e) || 0,
    };
  } else {
    const body = extracted.slice(WITHDRAW_ORDER_PREFIX.length);
    const dotIdx = body.lastIndexOf('.');
    if (dotIdx <= 0) {
      return { valid: false, errorType: 'FORMAT', reason: 'Malformed withdrawal order code.' };
    }
    const payloadB64 = body.slice(0, dotIdx);
    const mac = body.slice(dotIdx + 1).toUpperCase();
    const macHex = sha256Hex(`${payloadB64}:${WITHDRAW_ORDER_SALT}`);
    const expectedMac = (BigInt('0x' + macHex.slice(0, 12)) % (36n ** 6n))
      .toString(36)
      .toUpperCase()
      .padStart(6, '0');
    if (mac !== expectedMac) {
      return {
        valid: false,
        errorType: 'SIGNATURE',
        reason: 'Order code signature is invalid or was modified.',
      };
    }

    let decodedStr: string;
    try {
      decodedStr = decodeUtf8Base64Url(payloadB64);
    } catch {
      return { valid: false, errorType: 'FORMAT', reason: 'Unable to read order code data.' };
    }
    const parts = decodedStr.split('|');
    if (parts.length < 8) {
      return { valid: false, errorType: 'FORMAT', reason: 'Incomplete withdrawal order code.' };
    }
    const [fullName, acctCompact, bankShort, phoneCompact, walletFlag, amountCents36, expOffset36, refRaw] = parts;
    const wallet: 'INCOME' | 'PERSONAL' = walletFlag === 'P' ? 'PERSONAL' : 'INCOME';
    const amount = Math.round(parseInt(amountCents36, 36)) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      return { valid: false, errorType: 'FORMAT', reason: 'Invalid withdrawal amount in code.' };
    }
    const feeAmount = Math.round(amount * (wallet === 'INCOME' ? 0.1 : 0) * 100) / 100;
    const netAmount = Math.round((amount - feeAmount) * 100) / 100;
    const expOffset = parseInt(expOffset36, 36);
    const expiryUnix = Number.isFinite(expOffset) && expOffset >= 0 ? FIXED_EPOCH_SECONDS + expOffset : 0;
    const normPhone = decodePhoneCompact(phoneCompact);
    data = {
      phone: formatPhoneDisplay(normPhone) || normPhone,
      normalizedPhone: normPhone,
      fullName: String(fullName || '').trim(),
      bankName: SHORT_TO_BANK[String(bankShort || '').toUpperCase()] || String(bankShort || '').trim(),
      accountNumber: decodeAccountCompact(acctCompact),
      wallet,
      amount,
      feeAmount,
      netAmount,
      ref: normalizePaymentRef(refRaw),
      issuedAtUnix: expiryUnix > WITHDRAW_ORDER_TTL_SECONDS ? expiryUnix - WITHDRAW_ORDER_TTL_SECONDS : 0,
      expiryUnix,
    };
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (!data.expiryUnix || nowSec > data.expiryUnix) {
    return {
      valid: false,
      expired: true,
      errorType: 'EXPIRED',
      reason: 'This withdrawal order code expired (30-minute limit exceeded). Ask the user to resend a fresh code.',
      code: extracted,
      data,
    };
  }

  return {
    valid: true,
    code: extracted,
    data,
  };
}

export function formatWithdrawalOrderMessage(data: WithdrawalOrderData, code: string): string {
  return [
    'WITHDRAWAL ORDER REQUEST',
    `Order Ref: ${data.ref}`,
    `Full Name: ${data.fullName || 'N/A'}`,
    `Phone: ${data.phone || 'N/A'}`,
    `Bank: ${data.bankName || 'N/A'}`,
    `Account Number: ${data.accountNumber || 'N/A'}`,
    `Gross Amount: ETB ${data.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `Fee (${data.wallet === 'INCOME' ? '10%' : '0%'}): -ETB ${data.feeAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `Net Payout: ETB ${data.netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `Valid For: 30 minutes`,
    '',
    `Order Code: ${code}`,
  ].join('\n');
}

export function formatCountdownMMSS(expiryUnix: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, expiryUnix - Math.floor(nowMs / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface PaidWithdrawalOrderRecord {
  ref: string;
  phone?: string;
  amount?: number;
  netAmount?: number;
  accountNumber?: string;
  fullName?: string;
  paidAt: number;
  code?: string;
  txId?: string;
}

export function getPaidWithdrawalOrders(): Record<string, PaidWithdrawalOrderRecord> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PAID_WITHDRAWAL_ORDERS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function markWithdrawalOrderPaid(
  record: PaidWithdrawalOrderRecord
): Record<string, PaidWithdrawalOrderRecord> {
  const key = normalizePaymentRef(record.ref || '');
  const current = getPaidWithdrawalOrders();
  if (!key) return current;
  const next: Record<string, PaidWithdrawalOrderRecord> = {
    ...current,
    [key]: {
      ...record,
      ref: key,
      paidAt: record.paidAt || Date.now(),
    },
  };
  try {
    localStorage.setItem(STORAGE_KEYS.PAID_WITHDRAWAL_ORDERS, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
