import { useEffect, useState } from 'react';
import { apiUrl } from '../lib/apiConfig';

export type DbBackendStatus = 'checking' | 'online' | 'local';

type StatusListener = (status: DbBackendStatus) => void;

let currentStatus: DbBackendStatus = 'checking';
let inFlightHealthCheck: Promise<DbBackendStatus> | null = null;
const listeners = new Set<StatusListener>();

function emitStatus(next: DbBackendStatus) {
  if (currentStatus === next) return;
  currentStatus = next;
  listeners.forEach((fn) => {
    try {
      fn(next);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function reportDbBackendStatus(status: DbBackendStatus): void {
  emitStatus(status);
}

export function getDbBackendStatus(): DbBackendStatus {
  return currentStatus;
}

export function isNeonOnline(): boolean {
  return currentStatus === 'online';
}

export function subscribeDbBackendStatus(listener: StatusListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function checkDbBackendHealth(timeoutMs = 3000): Promise<DbBackendStatus> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return currentStatus;
  }
  if (inFlightHealthCheck) return inFlightHealthCheck;

  inFlightHealthCheck = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(apiUrl('/api/health'), {
        method: 'GET',
        signal: controller?.signal,
      });
      if (!res.ok) {
        emitStatus('local');
        return 'local';
      }
      const json = await res.json();
      const next: DbBackendStatus = json?.database === 'postgres' ? 'online' : 'local';
      emitStatus(next);
      return next;
    } catch {
      emitStatus('local');
      return 'local';
    } finally {
      if (timer !== null) window.clearTimeout(timer);
      inFlightHealthCheck = null;
    }
  })();

  return inFlightHealthCheck;
}

export function useDbBackendStatus(): DbBackendStatus {
  const [status, setStatus] = useState<DbBackendStatus>(() => getDbBackendStatus());

  useEffect(() => {
    const unsub = subscribeDbBackendStatus((next) => setStatus(next));
    if (getDbBackendStatus() === 'checking') {
      void checkDbBackendHealth();
    }
    return unsub;
  }, []);

  return status;
}
