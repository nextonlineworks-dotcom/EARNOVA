/**
 * Offline-First Two-Way Cryptographic Invitation & Gift Code Engine
 * Uses pure-JS SHA-256 (synchronous, works in any WebView/APK/offline browser),
 * UTF-8 + Base64URL encoding, truncated MACs, and constant-time byte comparison.
 */

export const APP_NAME = "Sunshine's Library";
export const DEFAULT_APP_ORIGIN = 'https://earnova.nextonlineworks.workers.dev';
export const APK_DISPLAY_NAME = "Sunshine's Library";
export const APK_FILE_NAME = 'Sunshines-Library.apk';
export const APK_DOWNLOAD_URL = '/downloads/Sunshines-Library.apk';
export const REGISTER_BONUS_AMOUNT = 100;
export const INVITE_BONUS_AMOUNT = 150;
export const JOB_INVITE_GIFT_PERCENT = 0.12;
export const REWARD_UNIT = 'ETB';
export const INVITER_PREFIX = 'APP-INV-';
export const GIFT_PREFIX = 'APP-GIFT-';
export const SHARE_BALANCE_PREFIX = 'APP-BAL-';
export const SHARE_BALANCE_FEE_PERCENT = 0.05;
export const SHARE_BALANCE_TTL_SECONDS = 10 * 60;
export const INVITE_CRYPTO_SALT = 'EARNOVA_INVITE_GIFT_PRIVATE_SALT_2026_V1';
export const INVITER_MAC_BYTES = 4;
export const GIFT_MAC_BYTES = 6;
export const SHARE_BALANCE_MAC_BYTES = 6;

export function isRegularUserLevel(level?: string | null): boolean {
  const norm = String(level || '').trim().toUpperCase();
  if (!norm || norm === 'INTERN' || norm === 'GUEST' || norm === 'FREE') return false;
  return true;
}

export const CYCLE_RESET_THRESHOLDS = [3, 10, 20, 30, 40, 50, 100, 200, 300, 400, 500];

export type SupportedInviteLang = 'EN' | 'AM' | 'OR' | 'SO';

export interface AdminInvitedMember {
  id: string;
  name: string;
  phoneTail: string;
  amount: number;
  status: 'pending' | 'credited';
  createdAt: string;
}

export interface ClaimedInviteReward {
  dedupeKey: string;
  inviteeName: string;
  inviteePhoneKey: string;
  amount: number;
  giftTag?: string;
  status: 'pending' | 'credited';
  createdAt: string;
  creditedAt?: string;
}

export interface VerifiedInviterPayload {
  name: string;
  phone: string;
  normalizedPhone: string;
  maskedPhone: string;
  rank: string;
  copyCount: number;
  code: string;
}

export interface VerifiedGiftPayload {
  inviterPhoneKey: string;
  inviteePhoneKey: string;
  inviteeName: string;
  amount: number;
  giftTag: string;
  dedupeKey: string;
  code: string;
}

export interface VerifiedShareBalancePayload {
  senderPhoneKey: string;
  receiverPhoneKey: string;
  amount: number;
  nonce: string;
  timestamp: number;
  expiresAt: number;
  dedupeKey: string;
  code: string;
}

// --- Pure-JS Synchronous SHA-256 returning 32 raw bytes ---

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Encode(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      i++;
      code = 0x10000 + (((code & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function utf8Decode(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export function sha256Bytes(input: string): Uint8Array {
  const msg = utf8Encode(input);
  const bitLen = msg.length * 8;
  const paddedLen = Math.ceil((msg.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[msg.length] = 0x80;

  const view = new DataView(padded.buffer);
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
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

// --- Base64URL Encoding / Decoding ---

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64UrlEncode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_CHARS[(triple >> 18) & 0x3f];
    out += B64_CHARS[(triple >> 12) & 0x3f];
    out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 0x3f] : '';
    out += i + 2 < bytes.length ? B64_CHARS[triple & 0x3f] : '';
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_');
}

export function base64UrlDecode(b64url: string): Uint8Array | null {
  try {
    const cleaned = b64url.trim().replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) return null;
    const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
    const bytes: number[] = [];
    for (let i = 0; i < padded.length; i += 4) {
      const c0 = B64_CHARS.indexOf(padded[i]);
      const c1 = B64_CHARS.indexOf(padded[i + 1]);
      const c2 = padded[i + 2] === '=' ? -1 : B64_CHARS.indexOf(padded[i + 2]);
      const c3 = padded[i + 3] === '=' ? -1 : B64_CHARS.indexOf(padded[i + 3]);
      if (c0 === -1 || c1 === -1) return null;
      bytes.push((c0 << 2) | (c1 >> 4));
      if (c2 !== -1) bytes.push(((c1 & 0x0f) << 4) | (c2 >> 2));
      if (c3 !== -1) bytes.push(((c2 & 0x03) << 6) | c3);
    }
    return new Uint8Array(bytes);
  } catch {
    return null;
  }
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// --- Phone Normalization & Masking ---

const COUNTRY_CODES = ['251', '254', '234', '233', '255', '256', '27', '44', '91', '971', '1'];

export function normalizeInvitePhone(phone: string | undefined | null): string {
  if (!phone) return '';
  let digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('00') && digits.length > 10) {
    digits = digits.slice(2);
  }
  for (const cc of COUNTRY_CODES) {
    if (digits.startsWith(cc) && digits.length - cc.length >= 9) {
      digits = digits.slice(cc.length);
      break;
    }
  }
  digits = digits.replace(/^0+/, '');
  return digits;
}

export function getPhoneTail(phone: string | undefined | null): string {
  const norm = normalizeInvitePhone(phone);
  return norm.length >= 4 ? norm.slice(-4) : norm;
}

export function maskInviterPhone(phone: string | undefined | null): string {
  const raw = String(phone || '').replace(/\D/g, '');
  const norm = normalizeInvitePhone(phone);
  const display = norm.length === 9 ? `0${norm}` : raw.length >= 9 && raw.length <= 10 ? raw : norm ? `0${norm}` : raw;
  if (display.length < 6) {
    if (display.length <= 2) return '*'.repeat(display.length);
    return `${display.slice(0, 2)}${'*'.repeat(Math.max(1, display.length - 4))}${display.slice(-2)}`;
  }
  const leadCount = 4;
  const trailCount = 2;
  const maskCount = Math.max(4, display.length - leadCount - trailCount);
  return `${display.slice(0, leadCount)}${'*'.repeat(maskCount)}${display.slice(-trailCount)}`;
}

// --- Code Extraction ---

function sanitizePipeField(val: string | undefined | null, fallback = 'Member'): string {
  const cleaned = String(val || '').replace(/\|/g, ' ').trim();
  return cleaned || fallback;
}

export function extractInviterCode(rawInput: string): string | null {
  const match = String(rawInput || '').match(/APP-INV-[A-Za-z0-9_-]+/);
  return match ? match[0] : null;
}

export function extractGiftCode(rawInput: string): string | null {
  const match = String(rawInput || '').match(/APP-GIFT-[A-Za-z0-9_-]+/);
  return match ? match[0] : null;
}

export function extractShareBalanceCode(rawInput: string): string | null {
  const match = String(rawInput || '').match(/APP-BAL-[A-Za-z0-9_-]+/);
  return match ? match[0] : null;
}

export const PENDING_INVITE_STORAGE_KEY = 'earnova_pending_invite_code';

const INVITE_QUERY_KEYS = ['ref', 'invite', 'inviteCode', 'invite_code', 'inviter', 'code', 'r'];

function readParamFromSearch(search: string): string {
  if (!search) return '';
  try {
    const clean = search.startsWith('?') ? search : `?${search}`;
    const params = new URLSearchParams(clean);
    for (const key of INVITE_QUERY_KEYS) {
      const val = params.get(key);
      if (val && val.trim()) {
        return val.trim().slice(0, 256);
      }
    }
  } catch {
    // Ignore malformed query string
  }
  return '';
}

export function extractInviteCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const fromSearch = readParamFromSearch(window.location.search || '');
    if (fromSearch) return fromSearch;

    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?');
    if (qIdx !== -1) {
      const fromHash = readParamFromSearch(hash.slice(qIdx));
      if (fromHash) return fromHash;
    }

    const tgParam = (window as any)?.Telegram?.WebApp?.initDataUnsafe?.start_param;
    if (typeof tgParam === 'string' && tgParam.trim()) {
      return tgParam.trim().slice(0, 256);
    }
  } catch {
    // Ignore access errors
  }
  return '';
}

export function savePendingInviteCode(raw: string): void {
  const cleaned = String(raw || '').trim().slice(0, 256);
  if (!cleaned) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PENDING_INVITE_STORAGE_KEY, cleaned);
    }
  } catch {}
}

export function getPendingInviteCode(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      return (localStorage.getItem(PENDING_INVITE_STORAGE_KEY) || '').trim();
    }
  } catch {}
  return '';
}

export function clearPendingInviteCode(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    }
  } catch {}
}

export function captureInviteCodeFromCurrentUrl(): { code: string; fromUrl: boolean } {
  const urlCode = extractInviteCodeFromUrl();
  if (urlCode) {
    savePendingInviteCode(urlCode);
    return { code: urlCode, fromUrl: true };
  }
  const saved = getPendingInviteCode();
  return { code: saved, fromUrl: false };
}

export interface ResolvedInviteCode {
  valid: boolean;
  format: 'app-inv' | 'ern' | 'phone' | 'unknown';
  code: string;
  inviterPhone: string;
  normalizedPhone: string;
  inviterName?: string;
  maskedPhone?: string;
  rank?: string;
}

export function resolveInviteCodeToPhone(rawInput: string): ResolvedInviteCode {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { valid: false, format: 'unknown', code: '', inviterPhone: '', normalizedPhone: '' };
  }

  // 1. Cryptographic APP-INV-... code (preserve hyphens inside base64url payload)
  const appInv = extractInviterCode(trimmed);
  if (appInv) {
    const check = verifyInviterCode(appInv, '');
    if (check.ok === true) {
      const norm = check.data.normalizedPhone;
      const phone = norm.length === 9 ? `0${norm}` : check.data.phone;
      return {
        valid: true,
        format: 'app-inv',
        code: appInv,
        inviterPhone: phone,
        normalizedPhone: norm,
        inviterName: check.data.name,
        maskedPhone: check.data.maskedPhone,
        rank: check.data.rank,
      };
    }
    return { valid: false, format: 'app-inv', code: appInv, inviterPhone: '', normalizedPhone: '' };
  }

  // 2. Masked base36 ERN-... code from InviteModal
  const ernMatch = trimmed.match(/^ERN-([A-Za-z0-9]+)$/i);
  if (ernMatch) {
    const decodedNum = parseInt(ernMatch[1], 36);
    if (Number.isFinite(decodedNum) && decodedNum > 0) {
      const decodedStr = String(decodedNum);
      const norm = normalizeInvitePhone(decodedStr);
      const phone = decodedStr.length === 9 ? `0${decodedStr}` : decodedStr;
      return {
        valid: true,
        format: 'ern',
        code: trimmed.toUpperCase(),
        inviterPhone: phone,
        normalizedPhone: norm,
        maskedPhone: maskInviterPhone(phone),
      };
    }
    return { valid: false, format: 'ern', code: trimmed, inviterPhone: '', normalizedPhone: '' };
  }

  // 3. Direct phone number fallback
  const digitsOnly = trimmed.replace(/[\s\-()]/g, '');
  if (/^\+?\d{9,15}$/.test(digitsOnly)) {
    const norm = normalizeInvitePhone(digitsOnly);
    const phone = norm.length === 9 ? `0${norm}` : digitsOnly.replace(/\D/g, '');
    return {
      valid: true,
      format: 'phone',
      code: phone,
      inviterPhone: phone,
      normalizedPhone: norm,
      maskedPhone: maskInviterPhone(phone),
    };
  }

  return { valid: false, format: 'unknown', code: trimmed, inviterPhone: '', normalizedPhone: '' };
}

// --- Family 1: Inviter Code (APP-INV-<base64url(payload || mac4)>) ---

export function generateInviterCode(params: {
  name: string;
  phone: string;
  rank?: string;
  copyCount?: number;
}): string {
  const cleanName = sanitizePipeField(params.name, 'Member');
  const cleanPhone = String(params.phone || '').replace(/\D/g, '') || normalizeInvitePhone(params.phone);
  const rank = sanitizePipeField(params.rank || 'INTERN', 'INTERN').toUpperCase();
  const copyCount = Math.max(0, Math.floor(Number(params.copyCount) || 0));

  const payload = `${cleanName}|${cleanPhone}|${rank}|${copyCount}`;
  const payloadBytes = utf8Encode(payload);
  const mac = sha256Bytes(`INV_V1:${payload}:${INVITE_CRYPTO_SALT}`).slice(0, INVITER_MAC_BYTES);

  const combined = new Uint8Array(payloadBytes.length + mac.length);
  combined.set(payloadBytes, 0);
  combined.set(mac, payloadBytes.length);

  return `${INVITER_PREFIX}${base64UrlEncode(combined)}`;
}

export function verifyInviterCode(
  rawInput: string,
  currentUserPhone: string
):
  | { ok: true; data: VerifiedInviterPayload }
  | { ok: false; error: 'InvalidFormat' | 'InvalidSignature' | 'SelfInviteNotAllowed'; reason: string } {
  const code = extractInviterCode(rawInput);
  if (!code) {
    return { ok: false, error: 'InvalidFormat', reason: `Please paste a valid ${INVITER_PREFIX}... inviter code.` };
  }
  const encoded = code.slice(INVITER_PREFIX.length);
  const combined = base64UrlDecode(encoded);
  if (!combined || combined.length <= INVITER_MAC_BYTES + 3) {
    return { ok: false, error: 'InvalidFormat', reason: 'Inviter code is corrupted or incomplete.' };
  }
  const payloadBytes = combined.slice(0, combined.length - INVITER_MAC_BYTES);
  const givenMac = combined.slice(combined.length - INVITER_MAC_BYTES);
  const payload = utf8Decode(payloadBytes);
  const expectedMac = sha256Bytes(`INV_V1:${payload}:${INVITE_CRYPTO_SALT}`).slice(0, INVITER_MAC_BYTES);

  if (!constantTimeEqual(givenMac, expectedMac)) {
    return { ok: false, error: 'InvalidSignature', reason: 'Inviter code signature check failed.' };
  }

  const parts = payload.split('|');
  if (parts.length < 4) {
    return { ok: false, error: 'InvalidFormat', reason: 'Inviter code payload is invalid.' };
  }
  const [name, phone, rank, copyCountStr] = parts;
  const inviterNorm = normalizeInvitePhone(phone);
  const currentNorm = normalizeInvitePhone(currentUserPhone);

  if (!inviterNorm) {
    return { ok: false, error: 'InvalidFormat', reason: 'Inviter phone number is invalid.' };
  }
  if (currentNorm && inviterNorm === currentNorm) {
    return { ok: false, error: 'SelfInviteNotAllowed', reason: 'You cannot use your own inviter code.' };
  }

  return {
    ok: true,
    data: {
      name: name || 'Member',
      phone,
      normalizedPhone: inviterNorm,
      maskedPhone: maskInviterPhone(phone),
      rank: rank || 'INTERN',
      copyCount: Math.max(0, Number(copyCountStr) || 0),
      code,
    },
  };
}

// --- Family 2: Return Gift Bonus Code (APP-GIFT-<base64url(payload || mac6)>) ---

export function generateGiftBonusCode(params: {
  inviterPhone: string;
  inviteePhone: string;
  inviteeName: string;
  amount?: number;
  giftTag?: string;
}): string {
  const normInviter = normalizeInvitePhone(params.inviterPhone);
  const normInvitee = normalizeInvitePhone(params.inviteePhone);
  const cleanInviteeName = sanitizePipeField(params.inviteeName, 'Friend');
  const cleanTag = sanitizePipeField(params.giftTag || 'INV', 'INV').toUpperCase();
  const safeAmount = Math.max(1, Math.round(Number(params.amount) || INVITE_BONUS_AMOUNT));

  // Keep 3-part payload for standard 150 ETB invite bonus, 5-part for 10% job-join gifts or custom amounts
  const payload =
    cleanTag === 'INV' && safeAmount === INVITE_BONUS_AMOUNT
      ? `${normInviter}|${normInvitee}|${cleanInviteeName}`
      : `${normInviter}|${normInvitee}|${cleanInviteeName}|${safeAmount}|${cleanTag}`;
  const payloadBytes = utf8Encode(payload);
  const mac = sha256Bytes(`GIFT_V1:${payload}:${INVITE_CRYPTO_SALT}`).slice(0, GIFT_MAC_BYTES);

  const combined = new Uint8Array(payloadBytes.length + mac.length);
  combined.set(payloadBytes, 0);
  combined.set(mac, payloadBytes.length);

  return `${GIFT_PREFIX}${base64UrlEncode(combined)}`;
}

export function verifyGiftBonusCode(
  rawInput: string,
  currentUserPhone: string,
  usedKeys: string[]
):
  | { ok: true; data: VerifiedGiftPayload }
  | {
      ok: false;
      error: 'InvalidFormat' | 'SelfReferralNotAllowed' | 'NotForThisAccount' | 'AlreadyRedeemed';
      reason: string;
    } {
  const code = extractGiftCode(rawInput);
  if (!code) {
    return { ok: false, error: 'InvalidFormat', reason: `Invalid format. Expected ${GIFT_PREFIX}...` };
  }
  const encoded = code.slice(GIFT_PREFIX.length);
  const combined = base64UrlDecode(encoded);
  if (!combined || combined.length <= GIFT_MAC_BYTES + 3) {
    return { ok: false, error: 'InvalidFormat', reason: 'Gift code is corrupted or incomplete.' };
  }
  const payloadBytes = combined.slice(0, combined.length - GIFT_MAC_BYTES);
  const givenMac = combined.slice(combined.length - GIFT_MAC_BYTES);
  const payload = utf8Decode(payloadBytes);
  const expectedMac = sha256Bytes(`GIFT_V1:${payload}:${INVITE_CRYPTO_SALT}`).slice(0, GIFT_MAC_BYTES);

  if (!constantTimeEqual(givenMac, expectedMac)) {
    return { ok: false, error: 'InvalidFormat', reason: 'Gift code verification failed (invalid signature).' };
  }

  const parts = payload.split('|');
  if (parts.length < 3) {
    return { ok: false, error: 'InvalidFormat', reason: 'Gift code payload is invalid.' };
  }
  const [targetInviterPhoneKey, inviteePhoneKey, inviteeName, amountStr, tagStr] = parts;
  const giftTag = (tagStr || 'INV').trim().toUpperCase();
  const parsedAmount = amountStr ? Math.round(Number(amountStr)) : INVITE_BONUS_AMOUNT;
  const amount = parsedAmount > 0 ? parsedAmount : INVITE_BONUS_AMOUNT;
  const currentNorm = normalizeInvitePhone(currentUserPhone);

  if (!targetInviterPhoneKey || !inviteePhoneKey) {
    return { ok: false, error: 'InvalidFormat', reason: 'Gift code phone binding is missing.' };
  }
  if (currentNorm && inviteePhoneKey === currentNorm) {
    return {
      ok: false,
      error: 'SelfReferralNotAllowed',
      reason: 'You cannot redeem the gift code generated by your own account.',
    };
  }
  if (currentNorm && targetInviterPhoneKey !== currentNorm) {
    return {
      ok: false,
      error: 'NotForThisAccount',
      reason: 'This gift code belongs to a different inviter account.',
    };
  }

  const dedupeKey =
    giftTag === 'INV'
      ? `INVITE_GIFT:${inviteePhoneKey}`
      : `INVITE_JOB_GIFT:${inviteePhoneKey}:${giftTag}`;
  if (usedKeys.includes(dedupeKey)) {
    return {
      ok: false,
      error: 'AlreadyRedeemed',
      reason:
        giftTag === 'INV'
          ? '12% invitation bonus for this friend has already been redeemed.'
          : `${giftTag} 12% invitation bonus for this friend has already been redeemed.`,
    };
  }

  return {
    ok: true,
    data: {
      inviterPhoneKey: targetInviterPhoneKey,
      inviteePhoneKey,
      inviteeName: inviteeName || 'Friend',
      amount,
      giftTag,
      dedupeKey,
      code,
    },
  };
}

// --- Family 3: Share Balance Claim Code (APP-BAL-<base64url(payload || mac6)>) ---

export function generateShareBalanceCode(params: {
  senderPhone: string;
  receiverPhone: string;
  amount: number;
  nonce?: string;
  timestamp?: number;
}): { code: string; dedupeKey: string; amount: number; nonce: string; timestamp: number; expiresAt: number } {
  const normSender = normalizeInvitePhone(params.senderPhone);
  const normReceiver = normalizeInvitePhone(params.receiverPhone);
  const safeAmount = Math.round((Number(params.amount) || 0) * 100) / 100;
  if (!normSender || !normReceiver) {
    throw new Error('Both sender and receiver phone numbers are required.');
  }
  if (normSender === normReceiver) {
    throw new Error('You cannot generate a balance code for your own phone number.');
  }
  if (!(safeAmount > 0)) {
    throw new Error('Transfer amount must be greater than 0.');
  }

  const nonce = String(params.nonce || Math.random().toString(36).slice(2, 8).toUpperCase()).replace(/[^A-Za-z0-9]/g, '') || 'BAL1';
  const timestamp = Math.floor(Number(params.timestamp) || Date.now() / 1000);
  const payload = `${normSender}|${normReceiver}|${safeAmount}|${nonce}|${timestamp}`;
  const payloadBytes = utf8Encode(payload);
  const mac = sha256Bytes(`BAL_V1:${payload}:${INVITE_CRYPTO_SALT}`).slice(0, SHARE_BALANCE_MAC_BYTES);

  const combined = new Uint8Array(payloadBytes.length + mac.length);
  combined.set(payloadBytes, 0);
  combined.set(mac, payloadBytes.length);

  const code = `${SHARE_BALANCE_PREFIX}${base64UrlEncode(combined)}`;
  const dedupeKey = `SHARE_BAL:${normSender}:${normReceiver}:${nonce}:${timestamp}`;
  const expiresAt = timestamp + SHARE_BALANCE_TTL_SECONDS;
  return { code, dedupeKey, amount: safeAmount, nonce, timestamp, expiresAt };
}

export function verifyShareBalanceCode(
  rawInput: string,
  currentUserPhone: string,
  usedKeys: string[],
  nowSeconds?: number
):
  | { ok: true; data: VerifiedShareBalancePayload }
  | {
      ok: false;
      error: 'InvalidFormat' | 'SelfTransferNotAllowed' | 'NotForThisAccount' | 'AlreadyClaimed' | 'Expired';
      reason: string;
    } {
  const code = extractShareBalanceCode(rawInput);
  if (!code) {
    return {
      ok: false,
      error: 'InvalidFormat',
      reason: `Please paste a valid ${SHARE_BALANCE_PREFIX}... balance code.`,
    };
  }
  const encoded = code.slice(SHARE_BALANCE_PREFIX.length);
  const combined = base64UrlDecode(encoded);
  if (!combined || combined.length <= SHARE_BALANCE_MAC_BYTES + 5) {
    return { ok: false, error: 'InvalidFormat', reason: 'Balance code is corrupted or incomplete.' };
  }
  const payloadBytes = combined.slice(0, combined.length - SHARE_BALANCE_MAC_BYTES);
  const givenMac = combined.slice(combined.length - SHARE_BALANCE_MAC_BYTES);
  const payload = utf8Decode(payloadBytes);
  const expectedMac = sha256Bytes(`BAL_V1:${payload}:${INVITE_CRYPTO_SALT}`).slice(0, SHARE_BALANCE_MAC_BYTES);

  if (!constantTimeEqual(givenMac, expectedMac)) {
    return { ok: false, error: 'InvalidFormat', reason: 'Balance code verification failed (invalid signature).' };
  }

  const parts = payload.split('|');
  if (parts.length < 5) {
    return { ok: false, error: 'InvalidFormat', reason: 'Balance code payload is invalid.' };
  }
  const [senderPhoneKey, receiverPhoneKey, amountStr, nonce, tsStr] = parts;
  const amount = Math.round((Number(amountStr) || 0) * 100) / 100;
  const timestamp = Math.floor(Number(tsStr) || 0);
  const expiresAt = timestamp + SHARE_BALANCE_TTL_SECONDS;
  const now = Math.floor(nowSeconds !== undefined ? nowSeconds : Date.now() / 1000);
  const currentNorm = normalizeInvitePhone(currentUserPhone);

  if (!senderPhoneKey || !receiverPhoneKey || !(amount > 0) || !nonce || !timestamp) {
    return { ok: false, error: 'InvalidFormat', reason: 'Balance code data is missing or invalid.' };
  }
  if (currentNorm && senderPhoneKey === currentNorm) {
    return {
      ok: false,
      error: 'SelfTransferNotAllowed',
      reason: 'You cannot claim a balance code generated by your own account.',
    };
  }
  if (currentNorm && receiverPhoneKey !== currentNorm) {
    return {
      ok: false,
      error: 'NotForThisAccount',
      reason: 'This balance code was generated for a different receiver phone number.',
    };
  }
  if (now > expiresAt) {
    return {
      ok: false,
      error: 'Expired',
      reason: 'This balance code has expired. Share Balance codes are only valid for 10 minutes.',
    };
  }

  const dedupeKey = `SHARE_BAL:${senderPhoneKey}:${receiverPhoneKey}:${nonce}:${timestamp}`;
  if (usedKeys.includes(dedupeKey)) {
    return {
      ok: false,
      error: 'AlreadyClaimed',
      reason: 'This balance code has already been claimed.',
    };
  }

  return {
    ok: true,
    data: {
      senderPhoneKey,
      receiverPhoneKey,
      amount,
      nonce,
      timestamp,
      expiresAt,
      dedupeKey,
      code,
    },
  };
}

// --- Progressive Cycle Reset Thresholds & Unified Team Count ---

export function getCycleResetThreshold(completedCycles: number): number {
  const safeCycles = Math.max(0, Math.floor(Number(completedCycles) || 0));
  if (safeCycles < CYCLE_RESET_THRESHOLDS.length) {
    return CYCLE_RESET_THRESHOLDS[safeCycles];
  }
  const extra = safeCycles - (CYCLE_RESET_THRESHOLDS.length - 1);
  return CYCLE_RESET_THRESHOLDS[CYCLE_RESET_THRESHOLDS.length - 1] + extra * 100;
}

export function getEffectiveInvitedCount(
  user: any,
  allUsers: any[],
  claimedRewardsCount: number,
  claimedPhoneTails: Set<string>
): number {
  const myPhoneNorm = normalizeInvitePhone(user?.phoneNumber || user?.phone || user?.id);
  const myIdNorm = normalizeInvitePhone(user?.id);
  const adminMembersCount = Array.isArray(user?.adminInvitedMembers) ? user.adminInvitedMembers.length : 0;

  const seenTails = new Set<string>(claimedPhoneTails);
  let unmatchedReferredByCount = 0;

  if (myPhoneNorm || myIdNorm) {
    for (const u of allUsers || []) {
      const invBy = normalizeInvitePhone(u?.invitedBy);
      if (!invBy) continue;
      if (invBy !== myPhoneNorm && invBy !== myIdNorm) continue;
      if (u?.status === 'inactive') continue;
      const tail = getPhoneTail(u?.phoneNumber || u?.id);
      if (tail && seenTails.has(tail)) continue;
      if (tail) seenTails.add(tail);
      unmatchedReferredByCount++;
    }
  }

  const combined = claimedRewardsCount + unmatchedReferredByCount + adminMembersCount;
  return Math.max(combined, Number(user?.referralCount) || 0);
}

// --- Localized Share Templates (EN, AM, OR, SO) ---

export function getShareTemplates(lang: SupportedInviteLang) {
  switch (lang) {
    case 'AM':
      return {
        shareWebsite: (code: string, url: string, maskedPhone?: string) =>
          `📚 ወደ ${APP_NAME} የመጽሐፍ ግምገማ መድረክ ተቀላቀሉ እና +${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT} የምዝገባ ጉርሻ ያግኙ!\n\n` +
          `ደረጃ 1፡ በ${url} ይመዝገቡ (+${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT} እንኳን ደህና መጡ ጉርሻ)።\n` +
          `ደረጃ 2፡ የስራ ደረጃ (Job 1+) ሲቀላቀሉ በ"Gift" ገጽ የአንድ ጊዜ የ12% ጉርሻ ኮድ ይፍጠሩ (ከቀሪ ሂሳብዎ አይቀነስም) እና መልሰው ይላኩልኝ።\n` +
          `ደረጃ 3፡ ጋባዡ ኮዱን በ"Gift" ገጽ በመጠቀም የ12% የግብዣ ጉርሻ ያገኛል!\n\n` +
          (maskedPhone ? `ጋባዥ፡ ${maskedPhone}\n` : '') +
          `የእኔ የጋባዥ ኮድ፡\n\`${code}\``,
        shareApk: (code: string, maskedPhone?: string) =>
          `📦 ${APP_NAME} (${APK_FILE_NAME}) አውርደው መጽሐፍትን በመገምገም ያግኙ!\n\n` +
          `+${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT} የምዝገባ ጉርሻ · 12% የግብዣ ጉርሻ (ከጓደኛዎ ቀሪ ሂሳብ አይቀነስም)።\n\n` +
          (maskedPhone ? `ጋባዥ፡ ${maskedPhone}\n` : '') +
          `የጋባዥ ኮድ፡ \`${code}\``,
        shareReturnGift: (giftCode: string, inviteeName: string, amount = 0, label = '12% invite bonus') =>
          `🎁 ሰላም! እኔ ${inviteeName} ነኝ — በ${APP_NAME} ተቀላቅያለሁ!\n` +
          `የ+${amount} ${REWARD_UNIT} (${label}) ጉርሻዎን ለማግኘት ይህንን የአንድ ጊዜ ኮድ በ"Gift" ገጽ ውስጥ ያስገቡ (ከእኔ ቀሪ ሂሳብ አልተቀነሰም)፡\n\n\`${giftCode}\``,
      };
    case 'OR':
      return {
        shareWebsite: (code: string, url: string, maskedPhone?: string) =>
          `📚 ${APP_NAME} madaallii kitaabaa irratti galmaa'aa fi badhaasa galmee +${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT} argadhaa!\n\n` +
          `Tarkaanfii 1: ${url} irratti galmaa'aa.\n` +
          `Tarkaanfii 2: Sadarkaa hojii (Job 1+) yeroo seentan fuula Gift banaa, koodii badhaasaa 12% si'a tokkoo uumaa (herrega keessan irraa hin hir'atu) naaf ergaa.\n\n` +
          (maskedPhone ? `Affeeraa: ${maskedPhone}\n` : '') +
          `Koodii affeerraa koo:\n\`${code}\``,
        shareApk: (code: string, maskedPhone?: string) =>
          `📦 ${APP_NAME} (${APK_FILE_NAME}) fe'adhaa fi kitaabota madaaluun galii argadhaa! Badhaasa affeerraa 12%.\n\n` +
          (maskedPhone ? `Affeeraa: ${maskedPhone}\n` : '') +
          `Koodii: \`${code}\``,
        shareReturnGift: (giftCode: string, inviteeName: string, amount = 0, label = '12% invite bonus') =>
          `🎁 Akkam! Ani ${inviteeName} — ${APP_NAME} irratti galmaa'eera!\n` +
          `Badhaasa +${amount} ${REWARD_UNIT} (${label}) fudhachuuf koodii kana fuula Gift keessatti galchi:\n\n\`${giftCode}\``,
      };
    case 'SO':
      return {
        shareWebsite: (code: string, url: string, maskedPhone?: string) =>
          `📚 Ku soo biir ${APP_NAME} qiimeynta buugaagta oo hel gunno isdiiwaangelin +${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT}!\n\n` +
          `Tallaabada 1: Isdiiwaangeli ${url}.\n` +
          `Tallaabada 2: Markaad ku biirto heerka shaqada (Job 1+), fur bogga Gift, samee koodhka gunnada 12% hal mar ah (kama go'ayo lacagtaada) oo ii soo dir.\n\n` +
          (maskedPhone ? `Martiqaade: ${maskedPhone}\n` : '') +
          `Koodhka martiqaadkayga:\n\`${code}\``,
        shareApk: (code: string, maskedPhone?: string) =>
          `📦 Soo dejiso ${APP_NAME} (${APK_FILE_NAME}) si aad buugaagta u qiimeyso! Gunno martiqaad 12%.\n\n` +
          (maskedPhone ? `Martiqaade: ${maskedPhone}\n` : '') +
          `Koodh: \`${code}\``,
        shareReturnGift: (giftCode: string, inviteeName: string, amount = 0, label = '12% invite bonus') =>
          `🎁 Salaan! Waxaan ahay ${inviteeName} — waxaan iska diiwaangeliyay ${APP_NAME}!\n` +
          `Geli koodhkan bogga Gift si aad u hesho +${amount} ${REWARD_UNIT} (${label}):\n\n\`${giftCode}\``,
      };
    default:
      return {
        shareWebsite: (code: string, url: string, maskedPhone?: string) =>
          `📚 Join ${APP_NAME} (Book Rating Platform) and get a +${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT} welcome bonus!\n\n` +
          `Step 1: Register at ${url} to receive your +${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT} registration bonus.\n` +
          `Step 2: When you join a Job level (Job 1+), open the Gift page, paste my inviter code below, and generate your one-time 12% bonus code (does NOT deduct from your balance) and send it back to me!\n` +
          `• Inviter redeems the code in the Gift Box to receive a 12% invitation bonus.\n\n` +
          (maskedPhone ? `Invited by: ${maskedPhone}\n` : '') +
          `My Inviter Code:\n\`${code}\``,
        shareApk: (code: string, maskedPhone?: string) =>
          `📦 Install ${APP_NAME} (${APK_FILE_NAME}) to earn daily rewards rating books!\n\n` +
          `+${REGISTER_BONUS_AMOUNT} ${REWARD_UNIT} welcome bonus · 12% invitation bonus (never deducted from your balance).\n\n` +
          (maskedPhone ? `Invited by: ${maskedPhone}\n` : '') +
          `Inviter Code: \`${code}\``,
        shareReturnGift: (giftCode: string, inviteeName: string, amount = 0, label = '12% invite bonus') =>
          `🎁 Hi! This is ${inviteeName} — I joined ${APP_NAME} using your invite!\n` +
          `Open the Gift page and paste this one-time ${label} code to claim your +${amount} ${REWARD_UNIT} reward (not deducted from my balance):\n\n\`${giftCode}\``,
      };
  }
}
