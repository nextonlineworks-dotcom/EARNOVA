/**
 * Persistent One-Time Anti-Abuse Invite Storage, In-Memory Promise Mutex,
 * Commission Lock/Auto-Release Helpers, and Native Share Bridges.
 */

import {
  APK_FILE_NAME,
  AdminInvitedMember,
  ClaimedInviteReward,
  INVITE_BONUS_AMOUNT,
  normalizeInvitePhone,
} from './inviteGiftCodeEngine';

const STORAGE_KEY = 'earnova_invite_storage_v1';
const DEVICE_GEN_LOCK_KEY = 'INVITE_GIFT_GEN_LOCK:DEVICE';

export interface JobUpgradeGiftCodeEntry {
  jobLevel: string;
  deposit: number;
  amount: number;
  code: string;
  inviterName?: string;
  inviterMaskedPhone?: string;
  createdAt: string;
}

export interface PerUserInviteState {
  inviterCodeCopyCount: number;
  hasUsedOneTimeGiftGeneration: boolean;
  generatedGiftCode?: string;
  verifiedInviterName?: string;
  verifiedInviterMaskedPhone?: string;
  verifiedInviterPhone?: string;
  jobUpgradeGiftCodes?: JobUpgradeGiftCodeEntry[];
  claimedRewards: ClaimedInviteReward[];
  pendingInviteEarnings: number;
  creditedInviteEarnings: number;
}

export interface InviteStorageRoot {
  users: Record<string, PerUserInviteState>;
  usedKeys: string[];
  deviceBound: Record<string, { lockedAt: string; code?: string; inviterPhone?: string }>;
}

const DEFAULT_USER_STATE = (): PerUserInviteState => ({
  inviterCodeCopyCount: 0,
  hasUsedOneTimeGiftGeneration: false,
  jobUpgradeGiftCodes: [],
  claimedRewards: [],
  pendingInviteEarnings: 0,
  creditedInviteEarnings: 0,
});

function loadRoot(): InviteStorageRoot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        users: parsed?.users && typeof parsed.users === 'object' ? parsed.users : {},
        usedKeys: Array.isArray(parsed?.usedKeys) ? parsed.usedKeys : [],
        deviceBound: parsed?.deviceBound && typeof parsed.deviceBound === 'object' ? parsed.deviceBound : {},
      };
    }
  } catch {}
  return { users: {}, usedKeys: [], deviceBound: {} };
}

function saveRoot(root: InviteStorageRoot): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(root));
  } catch (err) {
    console.warn('Could not persist invite storage:', err);
  }
}

function recalcTotals(state: PerUserInviteState): PerUserInviteState {
  let pending = 0;
  let credited = 0;
  for (const r of state.claimedRewards) {
    if (r.status === 'credited') credited += Number(r.amount) || 0;
    else pending += Number(r.amount) || 0;
  }
  state.pendingInviteEarnings = pending;
  state.creditedInviteEarnings = credited;
  return state;
}

// --- In-Memory Promise Mutex preventing double-taps & race conditions ---

let mutexTail: Promise<void> = Promise.resolve();

export async function withInviteMutex<T>(fn: () => Promise<T> | T): Promise<T> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = mutexTail;
  mutexTail = prev.then(() => gate);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

// --- Public State Accessors ---

export function getInviteStateForPhone(phone: string): PerUserInviteState {
  const key = normalizeInvitePhone(phone) || String(phone || 'anon');
  const root = loadRoot();
  const state = root.users[key] ? { ...DEFAULT_USER_STATE(), ...root.users[key] } : DEFAULT_USER_STATE();
  return recalcTotals(state);
}

export function getGlobalUsedInviteKeys(): string[] {
  return loadRoot().usedKeys;
}

export function isGiftGenerationLocked(phone: string): { locked: boolean; existingCode?: string; reason?: string } {
  const root = loadRoot();
  const key = normalizeInvitePhone(phone) || String(phone || 'anon');
  const acctLockKey = `INVITE_GIFT_GEN_LOCK:${key}`;
  const state = root.users[key];
  if (root.deviceBound[DEVICE_GEN_LOCK_KEY]) {
    return {
      locked: true,
      existingCode: root.deviceBound[DEVICE_GEN_LOCK_KEY].code || state?.generatedGiftCode,
      reason: 'A 1-time return gift code was already generated on this device.',
    };
  }
  if (root.deviceBound[acctLockKey] || state?.hasUsedOneTimeGiftGeneration) {
    return {
      locked: true,
      existingCode: root.deviceBound[acctLockKey]?.code || state?.generatedGiftCode,
      reason: 'Your account has already generated its 1-time return gift code.',
    };
  }
  return { locked: false };
}

export async function incrementInviterCopyCount(phone: string): Promise<number> {
  return withInviteMutex(() => {
    const key = normalizeInvitePhone(phone) || String(phone || 'anon');
    const root = loadRoot();
    const state = root.users[key] ? { ...DEFAULT_USER_STATE(), ...root.users[key] } : DEFAULT_USER_STATE();
    state.inviterCodeCopyCount = (Number(state.inviterCodeCopyCount) || 0) + 1;
    root.users[key] = state;
    saveRoot(root);
    return state.inviterCodeCopyCount;
  });
}

export async function lockOneTimeGiftGeneration(params: {
  phone: string;
  generatedCode: string;
  inviterName: string;
  inviterPhone: string;
  inviterMaskedPhone: string;
}): Promise<{ ok: boolean; error?: string; code?: string }> {
  return withInviteMutex(() => {
    const root = loadRoot();
    const key = normalizeInvitePhone(params.phone) || String(params.phone || 'anon');
    const acctLockKey = `INVITE_GIFT_GEN_LOCK:${key}`;

    if (root.deviceBound[DEVICE_GEN_LOCK_KEY]) {
      return {
        ok: false,
        error: 'A 1-time return gift code has already been generated on this device.',
        code: root.deviceBound[DEVICE_GEN_LOCK_KEY].code,
      };
    }
    if (root.deviceBound[acctLockKey] || root.users[key]?.hasUsedOneTimeGiftGeneration) {
      return {
        ok: false,
        error: 'Your account already generated its 1-time return gift code.',
        code: root.deviceBound[acctLockKey]?.code || root.users[key]?.generatedGiftCode,
      };
    }

    const nowIso = new Date().toISOString();
    root.deviceBound[DEVICE_GEN_LOCK_KEY] = {
      lockedAt: nowIso,
      code: params.generatedCode,
      inviterPhone: params.inviterPhone,
    };
    root.deviceBound[acctLockKey] = {
      lockedAt: nowIso,
      code: params.generatedCode,
      inviterPhone: params.inviterPhone,
    };

    const state = root.users[key] ? { ...DEFAULT_USER_STATE(), ...root.users[key] } : DEFAULT_USER_STATE();
    state.hasUsedOneTimeGiftGeneration = true;
    state.generatedGiftCode = params.generatedCode;
    state.verifiedInviterName = params.inviterName;
    state.verifiedInviterPhone = params.inviterPhone;
    state.verifiedInviterMaskedPhone = params.inviterMaskedPhone;
    root.users[key] = state;
    saveRoot(root);

    return { ok: true, code: params.generatedCode };
  });
}

export async function saveJobUpgradeGiftCode(
  phone: string,
  entry: JobUpgradeGiftCodeEntry
): Promise<JobUpgradeGiftCodeEntry[]> {
  return withInviteMutex(() => {
    const key = normalizeInvitePhone(phone) || String(phone || 'anon');
    const root = loadRoot();
    const state = root.users[key] ? { ...DEFAULT_USER_STATE(), ...root.users[key] } : DEFAULT_USER_STATE();
    const existing = Array.isArray(state.jobUpgradeGiftCodes) ? state.jobUpgradeGiftCodes : [];
    const filtered = existing.filter((e) => e.jobLevel !== entry.jobLevel);
    state.jobUpgradeGiftCodes = [entry, ...filtered];
    root.users[key] = state;
    saveRoot(root);
    return state.jobUpgradeGiftCodes;
  });
}

export async function recordClaimedInviteGiftReward(params: {
  inviterPhone: string;
  dedupeKey: string;
  inviteeName: string;
  inviteePhoneKey: string;
  amount: number;
  giftTag?: string;
  creditImmediately: boolean;
}): Promise<{ ok: boolean; reason?: string; state: PerUserInviteState; reward?: ClaimedInviteReward }> {
  return withInviteMutex(() => {
    const key = normalizeInvitePhone(params.inviterPhone) || String(params.inviterPhone || 'anon');
    const root = loadRoot();
    const state = root.users[key] ? { ...DEFAULT_USER_STATE(), ...root.users[key] } : DEFAULT_USER_STATE();

    if (root.usedKeys.includes(params.dedupeKey)) {
      return {
        ok: false,
        reason: 'This gift reward has already been redeemed.',
        state: recalcTotals(state),
      };
    }

    const nowIso = new Date().toISOString();
    const reward: ClaimedInviteReward = {
      dedupeKey: params.dedupeKey,
      inviteeName: params.inviteeName || 'Friend',
      inviteePhoneKey: params.inviteePhoneKey,
      amount: params.amount,
      giftTag: params.giftTag || 'INV',
      status: params.creditImmediately ? 'credited' : 'pending',
      createdAt: nowIso,
      ...(params.creditImmediately ? { creditedAt: nowIso } : {}),
    };

    root.usedKeys.push(params.dedupeKey);
    state.claimedRewards = [reward, ...(state.claimedRewards || [])];
    recalcTotals(state);
    root.users[key] = state;
    saveRoot(root);

    return { ok: true, state, reward };
  });
}

export async function releasePendingInviteEarningsForPhone(
  phone: string
): Promise<{ releasedAmount: number; releasedCount: number; state: PerUserInviteState }> {
  return withInviteMutex(() => {
    const key = normalizeInvitePhone(phone) || String(phone || 'anon');
    const root = loadRoot();
    const state = root.users[key] ? { ...DEFAULT_USER_STATE(), ...root.users[key] } : DEFAULT_USER_STATE();
    let releasedAmount = 0;
    let releasedCount = 0;
    const nowIso = new Date().toISOString();

    state.claimedRewards = (state.claimedRewards || []).map((r) => {
      if (r.status === 'pending') {
        releasedAmount += Number(r.amount) || 0;
        releasedCount++;
        return { ...r, status: 'credited' as const, creditedAt: nowIso };
      }
      return r;
    });

    recalcTotals(state);
    root.users[key] = state;
    saveRoot(root);

    return { releasedAmount, releasedCount, state };
  });
}

// --- Safe Copy & Native Android Capacitor Share Bridges ---

export async function copyToClipboardSafe(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function shareInviteText(text: string, title = 'EarnOva Invite'): Promise<'native' | 'web' | 'copied'> {
  const cap = (window as any)?.Capacitor?.Plugins?.InviteShare;
  if (cap?.shareText) {
    try {
      await cap.shareText({ title, text });
      return 'native';
    } catch {}
  }
  if (typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function') {
    try {
      await (navigator as any).share({ title, text });
      return 'web';
    } catch {}
  }
  await copyToClipboardSafe(text);
  return 'copied';
}

export async function shareInviteApkFile(fallbackText: string): Promise<'native' | 'fallback'> {
  const cap = (window as any)?.Capacitor?.Plugins?.InviteShare;
  if (cap?.shareInstalledApk) {
    try {
      await cap.shareInstalledApk({ fileName: APK_FILE_NAME, text: fallbackText });
      return 'native';
    } catch {}
  }
  await shareInviteText(fallbackText, APK_FILE_NAME);
  return 'fallback';
}

// --- Realistic Admin-Generated Team Members ---

const REALISTIC_FIRST_NAMES = [
  'Abebe', 'Dawit', 'Selam', 'Hana', 'Yonas', 'Mekdes', 'Biniam', 'Sara', 'Elias', 'Bethlehem',
  'Samuel', 'Tigist', 'Bereket', 'Meron', 'Nahom', 'Rahel', 'Kidus', 'Lydia', 'Robel', 'Mahlet',
];
const REALISTIC_LAST_NAMES = [
  'Kebede', 'Tadesse', 'Bekele', 'Alemayehu', 'Girma', 'Desta', 'Tesfaye', 'Wolde', 'Mekonnen', 'Hailu',
  'Alemu', 'Getachew', 'Kassa', 'Negash', 'Tefera', 'Assefa', 'Belay', 'Worku', 'Fekadu', 'Yilma',
];

export function generateRealisticAdminMember(
  seedOffset = 0,
  status: 'pending' | 'credited' = 'credited'
): AdminInvitedMember {
  const idxA = Math.floor(Math.random() * REALISTIC_FIRST_NAMES.length);
  const idxB = Math.floor(Math.random() * REALISTIC_LAST_NAMES.length);
  const tail = String(1000 + Math.floor(Math.random() * 8999));
  return {
    id: `adm_inv_${Date.now()}_${seedOffset}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${REALISTIC_FIRST_NAMES[idxA]} ${REALISTIC_LAST_NAMES[idxB]}`,
    phoneTail: tail,
    amount: INVITE_BONUS_AMOUNT,
    status,
    createdAt: new Date().toISOString(),
  };
}

export function generateFallbackTeamMember(index: number): AdminInvitedMember {
  const first = REALISTIC_FIRST_NAMES[(index * 7 + 3) % REALISTIC_FIRST_NAMES.length];
  const last = REALISTIC_LAST_NAMES[(index * 5 + 11) % REALISTIC_LAST_NAMES.length];
  const tail = String(1000 + ((index * 7919 + 1234) % 8999));
  return {
    id: `fallback_inv_${index}`,
    name: `${first} ${last}`,
    phoneTail: tail,
    amount: INVITE_BONUS_AMOUNT,
    status: 'credited',
    createdAt: new Date(Date.now() - (index + 1) * 86400000).toISOString(),
  };
}

// --- Offline Share Balance Code Storage & Anti-Double-Claim ---

const SHARE_BAL_STORAGE_KEY = 'earnova_share_balance_storage_v1';

export interface SentShareBalanceEntry {
  dedupeKey: string;
  receiverPhone: string;
  receiverMaskedPhone: string;
  amount: number;
  fee: number;
  sourceWallet: 'personal' | 'income';
  code: string;
  createdAt: string;
  expiresAt?: number;
}

export interface ClaimedShareBalanceEntry {
  dedupeKey: string;
  senderPhoneKey: string;
  amount: number;
  code: string;
  claimedAt: string;
}

export interface PerUserShareBalanceState {
  sentCodes: SentShareBalanceEntry[];
  claimedCodes: ClaimedShareBalanceEntry[];
}

interface ShareBalanceStorageRoot {
  users: Record<string, PerUserShareBalanceState>;
  usedKeys: string[];
}

function loadShareBalRoot(): ShareBalanceStorageRoot {
  try {
    const raw = localStorage.getItem(SHARE_BAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        users: parsed?.users && typeof parsed.users === 'object' ? parsed.users : {},
        usedKeys: Array.isArray(parsed?.usedKeys) ? parsed.usedKeys : [],
      };
    }
  } catch {}
  return { users: {}, usedKeys: [] };
}

function saveShareBalRoot(root: ShareBalanceStorageRoot): void {
  try {
    localStorage.setItem(SHARE_BAL_STORAGE_KEY, JSON.stringify(root));
  } catch (err) {
    console.warn('Could not persist share balance storage:', err);
  }
}

export function getShareBalanceStateForPhone(phone: string): PerUserShareBalanceState {
  const key = normalizeInvitePhone(phone) || String(phone || 'anon');
  const root = loadShareBalRoot();
  const userState = root.users[key];
  return {
    sentCodes: Array.isArray(userState?.sentCodes) ? userState.sentCodes : [],
    claimedCodes: Array.isArray(userState?.claimedCodes) ? userState.claimedCodes : [],
  };
}

export function getGlobalUsedShareBalanceKeys(): string[] {
  return loadShareBalRoot().usedKeys;
}

export async function recordSentShareBalanceCode(
  senderPhone: string,
  entry: SentShareBalanceEntry
): Promise<PerUserShareBalanceState> {
  return withInviteMutex(() => {
    const key = normalizeInvitePhone(senderPhone) || String(senderPhone || 'anon');
    const root = loadShareBalRoot();
    const current = root.users[key] || { sentCodes: [], claimedCodes: [] };
    current.sentCodes = [entry, ...(current.sentCodes || []).filter((e) => e.dedupeKey !== entry.dedupeKey)];
    root.users[key] = current;
    saveShareBalRoot(root);
    return current;
  });
}

export async function recordClaimedShareBalanceCode(
  receiverPhone: string,
  entry: ClaimedShareBalanceEntry
): Promise<{ ok: boolean; reason?: string; state: PerUserShareBalanceState }> {
  return withInviteMutex(() => {
    const key = normalizeInvitePhone(receiverPhone) || String(receiverPhone || 'anon');
    const root = loadShareBalRoot();
    const current = root.users[key] || { sentCodes: [], claimedCodes: [] };
    if (root.usedKeys.includes(entry.dedupeKey)) {
      return {
        ok: false,
        reason: 'This balance code has already been claimed.',
        state: current,
      };
    }
    root.usedKeys.push(entry.dedupeKey);
    current.claimedCodes = [entry, ...(current.claimedCodes || [])];
    root.users[key] = current;
    saveShareBalRoot(root);
    return { ok: true, state: current };
  });
}

