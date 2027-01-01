import React, { useEffect, useState } from 'react';
import { Download, Loader2, ExternalLink } from 'lucide-react';
import { cn } from '../lib/utils';
import {
  ApkReleaseInfo,
  fetchApkReleaseInfo,
  formatApkSize,
  getInitialApkReleaseInfo,
} from '../utils/apkDownload';

interface ApkDownloadButtonProps {
  className?: string;
  label?: string;
  showMeta?: boolean;
  showReleaseFallback?: boolean;
  tone?: 'light' | 'dark';
}

export function ApkDownloadButton({
  className,
  label = "Download Sunshine's Library APK",
  showMeta = true,
  showReleaseFallback = true,
  tone = 'light',
}: ApkDownloadButtonProps) {
  const [info, setInfo] = useState<ApkReleaseInfo>(() => getInitialApkReleaseInfo());
  const [pendingMsg, setPendingMsg] = useState<string | null>(null);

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

  const handleUnavailableClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setPendingMsg(
      "The latest Sunshine's Library APK is built automatically on GitHub and synced to both Cloudflare and your backend. Push this repository to GitHub to publish it here."
    );
  };

  return (
    <div className="space-y-1.5 w-full">
      {info.loading ? (
        <button
          type="button"
          disabled
          className={cn(
            'inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-blue-600/80 text-white text-xs font-bold shadow-sm',
            className
          )}
        >
          <Loader2 size={15} className="animate-spin" />
          <span>Checking latest APK...</span>
        </button>
      ) : info.available ? (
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
          onClick={handleUnavailableClick}
          className={cn(
            'inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-sm hover:bg-blue-700 active:scale-[0.98] transition-all cursor-pointer',
            className
          )}
        >
          <Download size={16} />
          <span>{label}</span>
        </button>
      )}

      {showReleaseFallback && info.available && info.releaseUrl && info.fileUrl && (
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

      {pendingMsg && (
        <p
          className={cn(
            'text-[11px] leading-snug rounded-lg px-2.5 py-2 text-center border',
            tone === 'dark'
              ? 'text-amber-200 bg-amber-500/10 border-amber-400/30'
              : 'text-amber-700 bg-amber-50 border-amber-200'
          )}
        >
          {pendingMsg}
        </p>
      )}
    </div>
  );
}
