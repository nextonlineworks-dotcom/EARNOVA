import React, { useMemo, useState, useRef, useEffect } from 'react';
import { List, Plus, Search, X, Phone, Check } from 'lucide-react';
import {
  GeneratedCodeEntry,
  IssuedGiftCode,
  IssuedUnlockCode,
  formatPhoneDisplay,
  getCodeLedger,
  getIssuedGiftCodes,
  getSavedPhones,
  getUnlockCodes,
  normalizePhoneDigits,
  recordUsedPhone,
  removeSavedPhone,
} from '../utils/verificationEngine';

export interface AdminPhoneSourceUser {
  id?: string;
  phone?: string;
  name?: string;
  displayName?: string;
}

export interface AdminPhoneSourceTx {
  phone?: string;
  userPhone?: string;
  phoneNumber?: string;
}

interface MergedPhoneOption {
  normalizedPhone: string;
  displayPhone: string;
  label?: string;
  source: 'registered' | 'saved' | 'ledger' | 'tx' | 'device';
  isRegistered: boolean;
  lastUsedAt: number;
}

interface AdminPhonePickerProps {
  value: string;
  onChange: (phone: string) => void;
  users?: AdminPhoneSourceUser[];
  transactions?: AdminPhoneSourceTx[];
  generatedCodes?: GeneratedCodeEntry[];
  giftCodes?: IssuedGiftCode[];
  unlockCodes?: IssuedUnlockCode[];
  label?: string;
  placeholder?: string;
  className?: string;
  onSavedListChange?: () => void;
}

function readDeviceSavedAccounts(): { phone: string; name?: string }[] {
  if (typeof localStorage === 'undefined') return [];
  const results: { phone: string; name?: string }[] = [];
  const keys = ['savedAccounts', 'earnova_local_profiles', 'earnova_saved_accounts'];
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string') results.push({ phone: item });
          else if (item && typeof item === 'object') {
            const p = item.phone || item.phoneNumber || item.id;
            if (typeof p === 'string') results.push({ phone: p, name: item.name || item.displayName });
          }
        }
      } else if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const val = v as Record<string, unknown>;
          const p = typeof val?.phone === 'string' ? val.phone : k;
          if (p) results.push({ phone: p, name: typeof val?.name === 'string' ? val.name : undefined });
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return results;
}

export const AdminPhonePicker: React.FC<AdminPhonePickerProps> = ({
  value,
  onChange,
  users = [],
  transactions = [],
  generatedCodes,
  giftCodes,
  unlockCodes,
  label = 'User Phone Number',
  placeholder = 'e.g. 0910324589',
  className = '',
  onSavedListChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const options = useMemo<MergedPhoneOption[]>(() => {
    const map = new Map<string, MergedPhoneOption>();
    const upsert = (
      rawPhone: string | undefined,
      source: MergedPhoneOption['source'],
      lastUsedAt: number,
      lbl?: string,
      isReg: boolean = false
    ) => {
      const norm = normalizePhoneDigits(rawPhone);
      if (!norm || norm.length < 7) return;
      const existing = map.get(norm);
      const display = formatPhoneDisplay(rawPhone || norm);
      if (!existing) {
        map.set(norm, {
          normalizedPhone: norm,
          displayPhone: display,
          label: lbl,
          source,
          isRegistered: isReg,
          lastUsedAt,
        });
      } else {
        existing.isRegistered = existing.isRegistered || isReg;
        existing.lastUsedAt = Math.max(existing.lastUsedAt, lastUsedAt);
        if (!existing.label && lbl) existing.label = lbl;
        if (isReg && existing.source !== 'registered') existing.source = 'registered';
      }
    };

    // 1. Saved persistent phones (most recently used timestamps)
    for (const s of getSavedPhones()) {
      upsert(s.phone || s.normalizedPhone, 'saved', s.lastUsedAt || 0, s.label, false);
    }

    // 2. Registered users
    for (const u of users) {
      upsert(u.phone || u.id, 'registered', 1, u.name || u.displayName, true);
    }

    // 3. Device savedAccounts / local profiles
    for (const acc of readDeviceSavedAccounts()) {
      upsert(acc.phone, 'device', 1, acc.name, false);
    }

    // 4. Generated recharge/withdraw codes ledger
    for (const c of generatedCodes ?? getCodeLedger()) {
      upsert(c.phone || c.normalizedPhone, 'ledger', c.createdAt || 1, undefined, false);
    }

    // 5. Issued gift codes
    for (const g of giftCodes ?? getIssuedGiftCodes()) {
      if (g.boundPhone || g.normalizedPhone) {
        upsert(g.boundPhone || g.normalizedPhone, 'ledger', g.createdAt || 1, undefined, false);
      }
      for (const p of g.claimedByPhones || []) {
        upsert(p, 'ledger', g.createdAt || 1, undefined, false);
      }
    }

    // 6. Unlock / order / WS codes
    for (const u of unlockCodes ?? getUnlockCodes()) {
      upsert(u.phone || u.normalizedPhone, 'ledger', u.createdAt || 1, undefined, false);
    }

    // 7. Transactions
    for (const tx of transactions) {
      const p = tx.phone || tx.userPhone || tx.phoneNumber;
      if (p) upsert(p, 'tx', 1, undefined, false);
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.lastUsedAt !== a.lastUsedAt) return b.lastUsedAt - a.lastUsedAt;
      if (a.isRegistered !== b.isRegistered) return a.isRegistered ? -1 : 1;
      return a.displayPhone.localeCompare(b.displayPhone);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, transactions, generatedCodes, giftCodes, unlockCodes, version]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qNorm = normalizePhoneDigits(query);
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.displayPhone.toLowerCase().includes(q) ||
        (qNorm && opt.normalizedPhone.includes(qNorm)) ||
        (opt.label && opt.label.toLowerCase().includes(q))
    );
  }, [options, query]);

  const queryNorm = normalizePhoneDigits(query);
  const valueNorm = normalizePhoneDigits(value);
  const canSaveQuery = queryNorm.length >= 7 && !options.some((o) => o.normalizedPhone === queryNorm);
  const canSaveValue = valueNorm.length >= 7 && !options.some((o) => o.normalizedPhone === valueNorm);

  const handleSelect = (opt: MergedPhoneOption) => {
    recordUsedPhone(opt.displayPhone, opt.label);
    onChange(opt.displayPhone);
    setOpen(false);
    setQuery('');
    setVersion((v) => v + 1);
    onSavedListChange?.();
  };

  const handleSaveNew = (phoneToSave: string) => {
    const norm = normalizePhoneDigits(phoneToSave);
    if (norm.length < 7) return;
    const formatted = formatPhoneDisplay(phoneToSave);
    recordUsedPhone(formatted, undefined, true);
    onChange(formatted);
    setQuery('');
    setOpen(false);
    setVersion((v) => v + 1);
    onSavedListChange?.();
  };

  const handleRemove = (e: React.MouseEvent, opt: MergedPhoneOption) => {
    e.stopPropagation();
    removeSavedPhone(opt.normalizedPhone);
    setVersion((v) => v + 1);
    onSavedListChange?.();
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
          {label}
        </label>
      )}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Phone className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full pl-9 pr-3 py-2.5 bg-slate-900 border border-white/10 rounded-xl text-xs font-bold text-white placeholder:text-slate-500 outline-none focus:border-blue-500 transition-colors"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen((prev) => !prev);
            setVersion((v) => v + 1);
          }}
          className="px-3 py-2.5 bg-slate-800 hover:bg-slate-700 border border-white/10 rounded-xl text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
        >
          <List className="w-3.5 h-3.5 text-blue-400" />
          <span>List</span>
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 bg-slate-900 border border-white/15 rounded-2xl shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-white/10 bg-slate-950/60">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search or type new phone..."
                className="w-full pl-8 pr-3 py-2 bg-slate-900 border border-white/10 rounded-lg text-xs text-white placeholder:text-slate-500 outline-none focus:border-blue-500"
                autoFocus
              />
            </div>

            {canSaveQuery && (
              <button
                type="button"
                onClick={() => handleSaveNew(query)}
                className="mt-2 w-full py-1.5 px-2.5 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 rounded-lg text-[11px] font-bold text-blue-300 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Save to List ({formatPhoneDisplay(query)})</span>
              </button>
            )}

            {!canSaveQuery && canSaveValue && !query && (
              <button
                type="button"
                onClick={() => handleSaveNew(value)}
                className="mt-2 w-full py-1.5 px-2.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 rounded-lg text-[11px] font-bold text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Save to List ({formatPhoneDisplay(value)})</span>
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-white/5">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-[11px] text-slate-400">
                No matching phone numbers. Type a phone above and tap + Save to List.
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = normalizePhoneDigits(value) === opt.normalizedPhone;
                return (
                  <div
                    key={opt.normalizedPhone}
                    onClick={() => handleSelect(opt)}
                    className={`px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-600/20 text-white' : 'hover:bg-white/5 text-slate-200'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          opt.isRegistered
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        {isSelected ? <Check className="w-3 h-3" /> : opt.displayPhone.slice(-2)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{opt.displayPhone}</div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {opt.label ? `${opt.label} • ` : ''}
                          {opt.isRegistered ? 'Registered' : opt.source === 'saved' ? 'Saved' : opt.source === 'ledger' ? 'Recent code' : opt.source === 'device' ? 'Device' : 'Transaction'}
                        </div>
                      </div>
                    </div>
                    {!opt.isRegistered && (
                      <button
                        type="button"
                        onClick={(e) => handleRemove(e, opt)}
                        title="Remove saved phone"
                        className="p-1 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
