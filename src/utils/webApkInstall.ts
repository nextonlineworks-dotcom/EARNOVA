import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type Listener = () => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let appInstalled = false;
let initialized = false;
const listeners = new Set<Listener>();

function emitChange() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

export function initWebApkInstallCapture(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  appInstalled = checkIsStandalone();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emitChange();
  });

  window.addEventListener('appinstalled', () => {
    appInstalled = true;
    deferredPrompt = null;
    emitChange();
  });

  try {
    const mq = window.matchMedia?.('(display-mode: standalone)');
    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', (ev) => {
        if (ev.matches) {
          appInstalled = true;
          deferredPrompt = null;
          emitChange();
        }
      });
    }
  } catch {}
}

// Capture immediately when module loads so early browser events are never missed
initWebApkInstallCapture();

export function canPromptWebApk(): boolean {
  initWebApkInstallCapture();
  return Boolean(deferredPrompt);
}

export function isWebApkInstalled(): boolean {
  initWebApkInstallCapture();
  return appInstalled || checkIsStandalone();
}

export type InstallPromptResult = 'accepted' | 'dismissed' | 'unavailable';

export async function promptWebApkInstall(): Promise<InstallPromptResult> {
  initWebApkInstallCapture();
  if (!deferredPrompt) {
    return 'unavailable';
  }
  try {
    const promptEvent = deferredPrompt;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    deferredPrompt = null;
    if (outcome === 'accepted') {
      appInstalled = true;
    }
    emitChange();
    return outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    emitChange();
    return 'unavailable';
  }
}

export function getDeviceInstallInfo() {
  if (typeof navigator === 'undefined') {
    return { isIOS: false, isAndroid: false, isInAppBrowser: false };
  }
  const ua = navigator.userAgent || '';
  const lower = ua.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(lower);
  const isAndroid = /android/.test(lower);
  const hasTelegramWebApp = Boolean((typeof window !== 'undefined' ? (window as any)?.Telegram?.WebApp?.initData : ''));
  const isInAppBrowser =
    hasTelegramWebApp ||
    /fban|fbav|instagram|line\/|micromessenger|snapchat|tiktok|bytedancewebview|wv\)/i.test(ua);
  return { isIOS, isAndroid, isInAppBrowser };
}

export function useWebApkInstall() {
  initWebApkInstallCapture();
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const { isIOS, isAndroid, isInAppBrowser } = getDeviceInstallInfo();
  const isInstalled = isWebApkInstalled();
  const isInstallable = !isInstalled && Boolean(deferredPrompt);

  return {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    install: promptWebApkInstall,
  };
}
