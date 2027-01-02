import React, { useEffect, useState } from 'react';
import { Download, Loader2, ExternalLink, CheckCircle2, Smartphone } from 'lucide-react';
import { cn } from '../lib/utils';
import {
  ApkReleaseInfo,
  fetchApkReleaseInfo,
  formatApkSize,
  getInitialApkReleaseInfo,
} from '../utils/apkDownload';
import { useWebApkInstall } from '../utils/webApkInstall';

interface ApkDownloadButtonProps {
  className?: string;
  label?: string;
  showMeta?: boolean;
  showReleaseFallback?: boolean;
  tone?: 'light' | 'dark';
  onInstalled?: () => void;
}

export function ApkDownloadButton({
  className,
  label = "Install Sunshine's Library App",
  showMeta = true,
  showReleaseFallback = true,
  tone = 'light',
  onInstalled,
}: ApkDownloadButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInAppBrowser, install } = useWebApkInstall();
  const [info, setInfo] = useState<ApkReleaseInfo>(() => getInitialApkReleaseInfo());
  const [installing, setInstalling] = useState(false);
  const [guideMsg, setGuideMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchApkReleaseInfo().then((result) => {
      if (active) setInfo(result);
    });
    return () => {
      active = false;
    };
  }, []);

  const sizeLabel = formatApkSize(info.sizeBytes);
  const metaParts: string[] = [];
  if (info.version) metaParts.push(`v${info.version}`);
  if (sizeLabel) metaParts.push(sizeLabel);

  const handleDirectWebApkInstall = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setGuideMsg(null);
    if (isInstallable) {
      setInstalling(true);
      try {
        const result = await install();
        if (result === 'accepted') {
          onInstalled?.();
        } else if (result === 'unavailable') {
          setGuideMsg(
            isIOS
              ? 'Tap Share in Safari, then choose "Add to Home Screen" to install.'
              : isInAppBrowser
              ? 'Tap the menu (⋮) and choose "Open in Chrome", then tap Install App to install the WebAPK.'
              : 'Open your browser menu (⋮) and tap "Install app" or "Add to Home screen" to install the WebAPK.'
          );
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    setGuideMsg(
      isIOS
        ? 'Tap the Share button in Safari, then tap "Add to Home Screen" to install Sunshine\'s Library.'
        : isInAppBrowser
        ? 'Tap the menu (⋮) and select "Open in Chrome", then tap Install App to install the WebAPK directly.'
        : isAndroid
        ? 'Tap Chrome\'s menu (⋮) and select "Install app" or "Add to Home screen" to install the WebAPK directly.'
        : 'Open your browser menu (⋮) and select "Install Sunshine\'s Library" to install directly.'
    );
  };

  if (isInstalled) {
    return (
      <div className="space-y-1.5 w-full">
        <div
          className={cn(
            'inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl text-xs font-bold border',
            tone === 'dark'
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200',
            className
          )}
        >
          <CheckCircle2 size={16} />
          <span>App Installed (WebAPK Ready)</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 w-full">
      {isInstallable ? (
        <button
          type="button"
          disabled={installing}
          onClick={handleDirectWebApkInstall}
          className={cn(
            'inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-sm hover:bg-blue-700 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-70',
            className
          )}
        >
          {installing ? <Loader2 size={15} className="animate-spin" /> : <Download size={16} />}
          <span>{installing ? 'Installing WebAPK...' : label}</span>
        </button>
      ) : info.available && !info.loading ? (
        <a
          href={info.url}
          download={info.fileName}
          className={cn(
            'inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-sm hover:bg-blue-700 active:scale-[0.98] transition-all',
            className
          )}
        >
          <Download size={16} />
          <span>
            {label}
            {showMeta && metaParts.length > 0 ? ` (${metaParts.join(' · ')})` : ''}
          </span>
        </a>
      ) : (
        <button
          type="button"
          onClick={handleDirectWebApkInstall}
          className={cn(
            'inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-sm hover:bg-blue-700 active:scale-[0.98] transition-all cursor-pointer',
            className
          )}
        >
          <Smartphone size={16} />
          <span>{label}</span>
        </button>
      )}

      {isInstallable && info.available && info.url && (
        <a
          href={info.url}
          download={info.fileName}
          className={cn(
            'inline-flex items-center justify-center gap-1 w-full text-[10.5px] font-semibold hover:underline pt-0.5',
            tone === 'dark' ? 'text-blue-300 hover:text-blue-200' : 'text-blue-600 hover:text-blue-700'
          )}
        >
          <Download size={11} />
          <span>
            Or download APK file
            {showMeta && metaParts.length > 0 ? ` (${metaParts.join(' · ')})` : ''}
          </span>
        </a>
      )}

      {showReleaseFallback && !isInstallable && info.available && info.releaseUrl && info.fileUrl && (
        <a
          href={info.releaseUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'inline-flex items-center justify-center gap-1 w-full text-[10.5px] font-semibold hover:underline pt-0.5',
            tone === 'dark' ? 'text-blue-300 hover:text-blue-200' : 'text-blue-600 hover:text-blue-700'
          )}
        >
          <ExternalLink size={11} />
          <span>Download from GitHub Releases</span>
        </a>
      )}

      {guideMsg && (
        <p
          className={cn(
            'text-[11px] leading-snug rounded-lg px-2.5 py-2 text-center border',
            tone === 'dark'
              ? 'text-blue-100 bg-blue-500/10 border-blue-400/30'
              : 'text-blue-800 bg-blue-50 border-blue-200'
          )}
        >
          {guideMsg}
        </p>
      )}
    </div>
  );
}
