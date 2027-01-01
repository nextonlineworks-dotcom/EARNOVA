import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Send, Headset, Users, ExternalLink } from 'lucide-react';
import WebApp from '@twa-dev/sdk';
import { getLocalSystemConfig } from '../utils/verificationEngine';

interface CommunityModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function normalizeTelegramUrl(raw?: string, fallback = 'https://t.me/Sunshines_Library_Support1'): string {
  const val = String(raw || '').trim();
  if (!val || /earnlink_officials/i.test(val)) return fallback;
  if (val.startsWith('https://') || val.startsWith('http://')) return val;
  const handle = val.replace(/^@/, '');
  return `https://t.me/${handle}`;
}

function extractTelegramHandle(url: string): string {
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    if (seg) return seg.startsWith('+') ? 'Private Channel Invite' : `@${seg}`;
  } catch {
    // ignore malformed URL
  }
  return url;
}

export function CommunityModal({ isOpen, onClose }: CommunityModalProps) {
  const cfg = getLocalSystemConfig();

  const links = [
    {
      id: 'support-1',
      title: "Sunshine's Library Support 1",
      subtitle: 'Direct help with deposits & withdrawals',
      url: normalizeTelegramUrl(cfg.telegramSupport1Url, 'https://t.me/Sunshines_Library_Support1'),
      icon: Headset,
      iconBg: 'bg-blue-50 text-blue-600',
      border: 'border-blue-100 hover:border-blue-300',
      badge: 'Support',
      badgeClass: 'bg-blue-50 text-blue-700',
    },
    {
      id: 'support-2',
      title: "Sunshine's Library Support 2",
      subtitle: 'Backup customer service desk',
      url: normalizeTelegramUrl(
        cfg.telegramSupport2Url && !/sunshines_support2/i.test(cfg.telegramSupport2Url) ? cfg.telegramSupport2Url : '',
        'https://t.me/Sunshines_Library_Support2'
      ),
      icon: Headset,
      iconBg: 'bg-indigo-50 text-indigo-600',
      border: 'border-indigo-100 hover:border-indigo-300',
      badge: 'Support',
      badgeClass: 'bg-indigo-50 text-indigo-700',
    },
    {
      id: 'channel',
      title: "Sunshine's Library Channel",
      subtitle: 'Announcements, updates & community news',
      url: normalizeTelegramUrl(cfg.telegramChannelUrl, 'https://t.me/Sunshines_Library'),
      icon: Users,
      iconBg: 'bg-sky-50 text-sky-600',
      border: 'border-sky-100 hover:border-sky-300',
      badge: 'Channel',
      badgeClass: 'bg-sky-50 text-sky-700',
    },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 320 }}
            className="w-full max-w-md bg-white rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-sky-500 to-blue-600 p-6 text-white relative">
              <button
                type="button"
                onClick={onClose}
                className="absolute top-4 right-4 p-2 bg-white/15 hover:bg-white/25 rounded-full transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X size={20} />
              </button>
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-white/20 rounded-xl backdrop-blur-md">
                  <Send size={22} />
                </div>
                <div>
                  <h2 className="text-lg font-black uppercase tracking-tight leading-none">
                    Support &amp; Community
                  </h2>
                  <p className="text-sky-100 text-[11px] font-bold uppercase tracking-wider mt-1">
                    Sunshine&apos;s Library · Telegram
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-3 bg-slate-50">
              {links.map((item) => {
                const Icon = item.icon;
                const handle = extractTelegramHandle(item.url);
                return (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => WebApp.HapticFeedback.impactOccurred('light')}
                    className={`w-full p-4 bg-white rounded-2xl border ${item.border} shadow-sm flex items-center gap-3.5 transition-all active:scale-[0.98] group`}
                  >
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${item.iconBg}`}>
                      <Icon size={20} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-black text-slate-900 truncate">{item.title}</p>
                        <span className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase shrink-0 ${item.badgeClass}`}>
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">
                        {item.subtitle}
                      </p>
                      <p className="text-[11px] font-mono font-bold text-sky-600 truncate mt-0.5">
                        {handle}
                      </p>
                    </div>
                    <ExternalLink size={16} className="text-slate-300 group-hover:text-sky-600 shrink-0 transition-colors" />
                  </a>
                );
              })}

              <button
                type="button"
                onClick={onClose}
                className="w-full mt-1 py-3 rounded-2xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-black text-xs uppercase tracking-wider transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
