// Shared API base URL helper allowing static-only hosts (Cloudflare Workers/Pages, GitHub Pages,
// Netlify, etc.) to talk directly to the hosted Node.js + Neon PostgreSQL backend.
// Leave VITE_API_BASE_URL unset on full-stack Node.js hosts to use same-origin /api/* routes.

function normalizeApiBaseUrl(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

export const API_BASE_URL = normalizeApiBaseUrl(
  (import.meta as unknown as { env?: Record<string, unknown> })?.env?.VITE_API_BASE_URL
);

export function apiUrl(path: string): string {
  if (!path) return API_BASE_URL;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}
