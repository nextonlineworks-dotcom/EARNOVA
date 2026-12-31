import {
  AuditLogEntry,
  GeneratedCodeEntry,
  IssuedGiftCode,
  IssuedUnlockCode,
  SystemConfigData,
  mergeUsedCodes,
} from './verificationEngine';
import { apiUrl } from '../lib/apiConfig';

// Admin session token kept strictly in JS memory (never localStorage)
let adminBearerToken: string | null = null;

export function setAdminBearerToken(token: string | null): void {
  adminBearerToken = token;
}

export function getAdminBearerToken(): string | null {
  return adminBearerToken;
}

function authHeaders(): HeadersInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminBearerToken) {
    headers.Authorization = `Bearer ${adminBearerToken}`;
  }
  return headers;
}

async function safeFetchJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(apiUrl(url), init);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchGateStatus(): Promise<{ configured: boolean; source: string } | null> {
  return safeFetchJson('/api/admin/gate-status');
}

export async function setupServerAdminGate(pin: string): Promise<{ ok: boolean; token?: string; error?: string }> {
  try {
    const res = await fetch(apiUrl('/api/admin/gate-setup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data?.error || 'Could not configure admin gate.' };
    if (data?.token) setAdminBearerToken(data.token);
    return { ok: true, token: data?.token };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

export async function verifyServerAdminGate(pin: string): Promise<{ ok: boolean; token?: string; error?: string; offline?: boolean }> {
  try {
    const res = await fetch(apiUrl('/api/admin/gate-verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data?.error || 'Invalid PIN.' };
    if (data?.token) setAdminBearerToken(data.token);
    return { ok: true, token: data?.token };
  } catch {
    return { ok: false, offline: true };
  }
}

export async function lockServerAdminGate(): Promise<void> {
  const token = adminBearerToken;
  setAdminBearerToken(null);
  if (!token) return;
  try {
    await fetch(apiUrl('/api/admin/gate-lock'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // ignore offline error
  }
}

export async function syncGeneratedCode(entry: GeneratedCodeEntry): Promise<void> {
  await safeFetchJson('/api/recharge-codes/generated', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(entry),
  });
}

export async function syncUsedCode(code: string, phone?: string): Promise<void> {
  await safeFetchJson('/api/recharge-codes/used', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, phone }),
  });
}

export async function pullUsedCodesFromServer(): Promise<string[]> {
  const data = await safeFetchJson<{ usedCodes?: string[] }>('/api/recharge-codes/used');
  if (data?.usedCodes && Array.isArray(data.usedCodes)) {
    return mergeUsedCodes(data.usedCodes);
  }
  return [];
}

export async function syncGiftCode(entry: IssuedGiftCode): Promise<void> {
  await safeFetchJson('/api/gift-codes', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(entry),
  });
}

export async function deleteGiftCodeRemote(idOrCode: string): Promise<void> {
  await safeFetchJson(`/api/gift-codes/${encodeURIComponent(idOrCode)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
}

export async function claimGiftCodeRemote(code: string, phone: string): Promise<void> {
  await safeFetchJson('/api/gift-codes/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, phone }),
  });
}

export async function syncUnlockCode(entry: IssuedUnlockCode): Promise<void> {
  const endpoint = entry.prefix === 'ORD' ? '/api/order-codes/generate' : '/api/unlock-codes/generate';
  await safeFetchJson(endpoint, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(entry),
  });
}

export async function redeemUnlockCodeRemote(code: string, isOrderCode: boolean): Promise<void> {
  const endpoint = isOrderCode ? '/api/order-codes/redeem' : '/api/unlock-codes/redeem';
  await safeFetchJson(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
}

export async function syncUserSnapshot(user: Record<string, unknown>): Promise<void> {
  const safe = { ...user };
  delete safe.password;
  await safeFetchJson('/api/users', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(safe),
  });
}

export async function deleteUserRemote(userId: string): Promise<void> {
  await safeFetchJson(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
}

export async function syncAuditLog(entry: AuditLogEntry): Promise<void> {
  await safeFetchJson('/api/audit-logs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  });
}

export async function syncSystemConfig(config: SystemConfigData): Promise<void> {
  await safeFetchJson('/api/system-config', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(config),
  });
}

export async function fetchSystemConfig(): Promise<Partial<SystemConfigData> | null> {
  const data = await safeFetchJson<{ config?: Partial<SystemConfigData> }>('/api/system-config');
  return data?.config || null;
}
