export interface ApkReleaseInfo {
  available: boolean;
  appName: string;
  fileName: string;
  version: string;
  versionCode: number;
  sizeBytes: number;
  builtAt: string;
  url: string;
  fileUrl: string;
  releaseUrl: string;
  loading: boolean;
}

const DEFAULT_APK_APP_NAME = "Sunshine's Library";
const DEFAULT_APK_FILE_NAME = 'Sunshines-Library.apk';
const DEFAULT_APK_PATH = '/downloads/Sunshines-Library.apk';

export function sanitizeApkUrl(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) {
    return value;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function getEnvApkOverrideUrl(): string {
  const raw = (import.meta as unknown as { env?: Record<string, unknown> })?.env?.VITE_APK_DOWNLOAD_URL;
  return sanitizeApkUrl(raw);
}

export function formatApkSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function getInitialApkReleaseInfo(): ApkReleaseInfo {
  const envUrl = getEnvApkOverrideUrl();
  return {
    available: Boolean(envUrl),
    appName: DEFAULT_APK_APP_NAME,
    fileName: DEFAULT_APK_FILE_NAME,
    version: '',
    versionCode: 0,
    sizeBytes: 0,
    builtAt: '',
    url: envUrl || DEFAULT_APK_PATH,
    fileUrl: envUrl ? '' : DEFAULT_APK_PATH,
    releaseUrl: envUrl || '',
    loading: !envUrl,
  };
}

export async function fetchApkReleaseInfo(): Promise<ApkReleaseInfo> {
  const envUrl = getEnvApkOverrideUrl();
  if (envUrl) {
    return {
      available: true,
      appName: DEFAULT_APK_APP_NAME,
      fileName: DEFAULT_APK_FILE_NAME,
      version: '',
      versionCode: 0,
      sizeBytes: 0,
      builtAt: '',
      url: envUrl,
      fileUrl: '',
      releaseUrl: envUrl,
      loading: false,
    };
  }

  try {
    const res = await fetch('/downloads/apk-info.json', { cache: 'no-store' });
    if (!res.ok) {
      return { ...getInitialApkReleaseInfo(), available: false, loading: false };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ...getInitialApkReleaseInfo(), available: false, loading: false };
    }
    const data = (await res.json()) as Record<string, unknown>;
    const fileUrl = sanitizeApkUrl(data.fileUrl);
    const releaseUrl = sanitizeApkUrl(data.releaseUrl);
    const resolvedUrl = fileUrl || releaseUrl || DEFAULT_APK_PATH;
    const available = Boolean(data.available) && Boolean(fileUrl || releaseUrl);

    return {
      available,
      appName:
        typeof data.appName === 'string' && data.appName.trim()
          ? data.appName.trim()
          : DEFAULT_APK_APP_NAME,
      fileName:
        typeof data.fileName === 'string' && data.fileName.trim()
          ? data.fileName.trim()
          : DEFAULT_APK_FILE_NAME,
      version: typeof data.version === 'string' ? data.version.trim() : '',
      versionCode: Number(data.versionCode) || 0,
      sizeBytes: Number(data.sizeBytes) || 0,
      builtAt: typeof data.builtAt === 'string' ? data.builtAt.trim() : '',
      url: resolvedUrl,
      fileUrl,
      releaseUrl,
      loading: false,
    };
  } catch {
    return { ...getInitialApkReleaseInfo(), available: false, loading: false };
  }
}
