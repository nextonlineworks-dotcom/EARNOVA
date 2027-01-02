import React, { useMemo, useState, useEffect } from 'react';
import {
  Shield,
  Lock,
  Unlock,
  Copy,
  Check,
  Key,
  Gift,
  Trash2,
  Plus,
  RefreshCw,
  AlertTriangle,
  Search,
  Building2,
  FileText,
  UserCog,
  DollarSign,
  Users,
  X,
  Eye,
  EyeOff,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  onSnapshot,
  arrayUnion,
} from 'firebase/firestore';
import { AdminPhonePicker } from './AdminPhonePicker';
import {
  AmountCodeKind,
  AuditLogEntry,
  EXPIRY_PRESETS,
  GeneratedCodeEntry,
  IssuedGiftCode,
  IssuedUnlockCode,
  ReceivingBankAccount,
  SystemConfigData,
  UnlockPrefix,
  VerifyWithdrawalOrderCodeResult,
  WITHDRAW_VERIFY_TTL_MINUTES,
  appendAuditLog,
  createRandomGiftCode,
  formatCountdownMMSS,
  formatExpiryDateTime,
  formatExpiryRemaining,
  formatPhoneDisplay,
  generateSignedAmountCode,
  generateSignedRejectCode,
  generateUnlockCode,
  getAuditLogs,
  getCodeLedger,
  getCodeStatus,
  getIssuedGiftCodes,
  getLocalAdminGateHash,
  DEFAULT_SYSTEM_CONFIG,
  getLocalSystemConfig,
  getPaidWithdrawalOrders,
  getUnlockCodes,
  getUsedCodes,
  isAdminExemptPhone,
  isForbiddenUniversalPhone,
  markWithdrawalOrderPaid,
  normalizeCodeKey,
  normalizePaymentRef,
  normalizePhoneDigits,
  PaidWithdrawalOrderRecord,
  recordUsedPhone,
  removeIssuedGiftCode,
  saveCodeToLedger,
  saveIssuedGiftCode,
  saveLocalSystemConfig,
  saveUnlockCode,
  setLocalAdminGateHash,
  sha256Pin,
  verifyWithdrawalOrderCode,
} from '../utils/verificationEngine';
import {
  deleteGiftCodeRemote,
  deleteUserRemote,
  fetchGateStatus,
  setupServerAdminGate,
  syncAuditLog,
  syncGeneratedCode,
  syncGiftCode,
  syncSystemConfig,
  syncUnlockCode,
  syncUserSnapshot,
  verifyServerAdminGate,
} from '../utils/offlineSync';

// ============================================================================
// Shared Copy Button Helper
// ============================================================================
const CopyChip: React.FC<{ text: string; label?: string; className?: string }> = ({
  text,
  label = 'Copy',
  className = '',
}) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback hidden textarea copy
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
        copied
          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
          : 'bg-white/10 hover:bg-white/15 text-slate-200 border border-white/10'
      } ${className}`}
    >
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
};

// ============================================================================
// 1. Admin Gate Screen (SHA-256 + Server scrypt / First-run setup)
// ============================================================================
interface AdminGateScreenProps {
  onUnlock: () => void;
  onBack: () => void;
  adminPhone?: string;
}

export const AdminGateScreen: React.FC<AdminGateScreenProps> = ({
  onUnlock,
  onBack,
  adminPhone,
}) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [mode, setMode] = useState<'loading' | 'setup' | 'verify'>('loading');
  const [source, setSource] = useState<string>('local');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const check = async () => {
      const server = await fetchGateStatus();
      if (!active) return;
      if (server) {
        setSource(server.source);
        if (server.configured) {
          setMode('verify');
        } else {
          setMode(getLocalAdminGateHash() ? 'verify' : 'setup');
        }
      } else {
        setSource('offline');
        setMode(getLocalAdminGateHash() ? 'verify' : 'setup');
      }
    };
    check();
    return () => {
      active = false;
    };
  }, []);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmed = pin.trim();
    if (trimmed.length < 4) {
      setError('Please choose a PIN/password with at least 4 characters.');
      return;
    }
    if (trimmed !== confirmPin.trim()) {
      setError('PIN entries do not match.');
      return;
    }
    setBusy(true);
    const pinHash = sha256Pin(trimmed);
    const srv = await setupServerAdminGate(trimmed);
    if (!srv.ok && srv.error && srv.error !== 'offline' && !srv.error.includes('already configured')) {
      setBusy(false);
      setError(srv.error);
      return;
    }
    setLocalAdminGateHash(pinHash);
    const entry = appendAuditLog({
      phone: adminPhone,
      actionType: 'ADMIN_GATE_SETUP',
      description: 'Admin console SHA-256 PIN gate initialized.',
      actor: adminPhone || 'admin',
    });
    syncAuditLog(entry).catch(() => {});
    setBusy(false);
    onUnlock();
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmed = pin.trim();
    if (!trimmed) {
      setError('Please enter your Admin Console PIN.');
      return;
    }
    setBusy(true);
    const srv = await verifyServerAdminGate(trimmed);
    if (srv.ok) {
      setLocalAdminGateHash(sha256Pin(trimmed));
      const entry = appendAuditLog({
        phone: adminPhone,
        actionType: 'ADMIN_GATE_UNLOCK',
        description: 'Admin console unlocked via verified gate credential.',
        actor: adminPhone || 'admin',
      });
      syncAuditLog(entry).catch(() => {});
      setBusy(false);
      onUnlock();
      return;
    }
    // Offline fallback check against local SHA-256 hash
    if (srv.offline || srv.error?.includes('not configured')) {
      const localHash = getLocalAdminGateHash();
      if (localHash && sha256Pin(trimmed) === localHash) {
        const entry = appendAuditLog({
          phone: adminPhone,
          actionType: 'ADMIN_GATE_UNLOCK_OFFLINE',
          description: 'Admin console unlocked offline via SHA-256 PIN check.',
          actor: adminPhone || 'admin',
        });
        syncAuditLog(entry).catch(() => {});
        setBusy(false);
        onUnlock();
        return;
      }
      if (!localHash && srv.error?.includes('not configured')) {
        setMode('setup');
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    setError(srv.error && srv.error !== 'offline' ? srv.error : 'Incorrect Admin PIN.');
  };

  return (
    <div className="min-h-screen bg-[#020617] text-white flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-slate-900/90 border border-white/10 rounded-3xl p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center mb-3">
            <Shield className="w-7 h-7 text-blue-400" />
          </div>
          <h2 className="text-lg font-black tracking-tight">
            {mode === 'setup' ? 'Create Admin Gate PIN' : 'Admin Console Gate'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {mode === 'setup'
              ? "Protect the Sunshine's Library Administration Console with a SHA-256 PIN."
              : 'Enter your Admin Gate PIN or password to continue.'}
          </p>
          {source === 'env' && (
            <span className="mt-2 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
              Managed by server environment
            </span>
          )}
        </div>

        {mode === 'loading' ? (
          <div className="py-8 flex justify-center">
            <RefreshCw className="w-6 h-6 text-blue-400 animate-spin" />
          </div>
        ) : (
          <form onSubmit={mode === 'setup' ? handleSetup : handleVerify} className="space-y-4">
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPin ? 'text' : 'password'}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  setError('');
                }}
                placeholder={mode === 'setup' ? 'New Admin PIN (min 4 chars)' : 'Enter Admin PIN'}
                autoFocus
                className="w-full pl-10 pr-10 py-3 bg-slate-950 border border-white/10 rounded-xl text-sm font-bold text-white outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {mode === 'setup' && (
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPin ? 'text' : 'password'}
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value);
                    setError('');
                  }}
                  placeholder="Confirm Admin PIN"
                  className="w-full pl-10 pr-4 py-3 bg-slate-950 border border-white/10 rounded-xl text-sm font-bold text-white outline-none focus:border-blue-500"
                />
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold text-center">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-xl text-sm font-black text-white transition-colors cursor-pointer"
            >
              {busy ? 'Checking...' : mode === 'setup' ? 'Save PIN & Open Console' : 'Unlock Console'}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={onBack}
          className="mt-4 w-full py-2.5 text-xs font-bold text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          Back to App
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Generated Code Ledger (shared by Deposits & Withdrawals desks)
// ============================================================================
interface GeneratedCodeLedgerProps {
  kind?: AmountCodeKind;
  entries: GeneratedCodeEntry[];
  usedCodes: string[];
  title?: string;
}

export const GeneratedCodeLedger: React.FC<GeneratedCodeLedgerProps> = ({
  kind,
  entries,
  usedCodes,
  title = 'Generated Code Ledger',
}) => {
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'USED' | 'EXPIRED'>('ALL');
  const filtered = useMemo(() => {
    return entries
      .filter((e) => !kind || e.kind === kind)
      .filter((e) => {
        if (filter === 'ALL') return true;
        return getCodeStatus(e, usedCodes) === filter;
      });
  }, [entries, kind, filter, usedCodes]);

  return (
    <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Key className="w-4 h-4 text-blue-400" />
          <h4 className="text-xs font-black uppercase tracking-wider text-white">{title}</h4>
          <span className="text-[10px] font-bold text-slate-400">({filtered.length})</span>
        </div>
        <div className="flex gap-1">
          {(['ALL', 'ACTIVE', 'USED', 'EXPIRED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                filter === tab
                  ? 'bg-blue-600 text-white'
                  : 'bg-white/5 text-slate-400 hover:bg-white/10'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No generated codes yet.
        </div>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {filtered.map((item) => {
            const status = getCodeStatus(item, usedCodes);
            const badgeClass =
              status === 'ACTIVE'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                : status === 'USED'
                ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                : 'bg-rose-500/20 text-rose-300 border-rose-500/30';
            return (
              <div
                key={item.id}
                className="p-3 bg-slate-950/70 border border-white/10 rounded-xl flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-black text-white tracking-wider">
                      {item.code}
                    </span>
                    {item.action === 'reject' && (
                      <span className="px-2 py-0.5 rounded border text-[9px] font-black bg-rose-500/25 text-rose-300 border-rose-500/40">
                        REJECT
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded border text-[9px] font-black ${badgeClass}`}>
                      {status}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>Phone: <strong className="text-slate-200">{item.phone}</strong></span>
                    <span>Amount: <strong className="text-emerald-300">ETB {item.amount.toLocaleString()}</strong></span>
                    {typeof item.taxAmount === 'number' && (
                      <span>10% Tax: <strong className="text-amber-300">ETB {item.taxAmount.toLocaleString()}</strong></span>
                    )}
                    <span>Ref: <strong className="text-slate-200">{item.ref}</strong></span>
                    <span>Exp: {formatExpiryDateTime(item.expiryUnix)} ({formatExpiryRemaining(item.expiryUnix)})</span>
                  </div>
                </div>
                <CopyChip text={item.code} label="Copy" />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. Recharge / Withdrawal Code Generator Card
// ============================================================================
interface AmountCodeGeneratorCardProps {
  kind: AmountCodeKind;
  users: any[];
  transactions: any[];
  generatedCodes: GeneratedCodeEntry[];
  usedCodes: string[];
  onCodeGenerated: (entry: GeneratedCodeEntry) => void;
  onMarkOrderPaid?: (payload: { ref: string; txId?: string; paidAt: number }) => void;
  prefill?: { phone: string; amount: string; ref: string; txId?: string } | null;
}

export const AmountCodeGeneratorCard: React.FC<AmountCodeGeneratorCardProps> = ({
  kind,
  users,
  transactions,
  generatedCodes,
  usedCodes,
  onCodeGenerated,
  onMarkOrderPaid,
  prefill,
}) => {
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [ref, setRef] = useState('');
  const [expiryMinutes, setExpiryMinutes] = useState<number>(
    kind === 'withdrawal' ? WITHDRAW_VERIFY_TTL_MINUTES : 1440
  );
  const [latestCode, setLatestCode] = useState<GeneratedCodeEntry | null>(null);
  const [codeAction, setCodeAction] = useState<'approve' | 'reject'>('approve');
  const [error, setError] = useState('');
  const [orderInput, setOrderInput] = useState('');
  const [decodedOrder, setDecodedOrder] = useState<VerifyWithdrawalOrderCodeResult | null>(null);
  const [tickMs, setTickMs] = useState(() => Date.now());
  const [paidOrders, setPaidOrders] = useState<Record<string, PaidWithdrawalOrderRecord>>(() =>
    getPaidWithdrawalOrders()
  );
  const [markingPaidRef, setMarkingPaidRef] = useState<string | null>(null);

  useEffect(() => {
    if (kind !== 'withdrawal') return;
    const t = setInterval(() => setTickMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [kind]);

  useEffect(() => {
    if (prefill) {
      setPhone(prefill.phone || '');
      setAmount(prefill.amount || '');
      setRef(prefill.ref || '');
      if (kind === 'withdrawal') {
        setExpiryMinutes(WITHDRAW_VERIFY_TTL_MINUTES);
      }
      setError('');
    }
  }, [prefill, kind]);

  const numericAmount = Number(amount) || 0;
  const taxPreview = kind === 'withdrawal' ? Math.round(numericAmount * 0.1) : 0;

  const handleDecodeOrder = (rawValue?: string) => {
    const text = rawValue !== undefined ? rawValue : orderInput;
    if (!text.trim()) {
      setDecodedOrder(null);
      return;
    }
    const res = verifyWithdrawalOrderCode(text, Date.now());
    setDecodedOrder(res);
    if (res.valid && res.data) {
      setPhone(res.data.phone);
      setAmount(String(res.data.amount));
      setRef(res.data.ref);
      setExpiryMinutes(WITHDRAW_VERIFY_TTL_MINUTES);
      setError('');
    }
  };

  const issueVerifyCode = (
    targetPhone: string,
    targetAmount: number,
    targetRef: string,
    ttlMin: number,
    action: 'approve' | 'reject' = 'approve'
  ) => {
    const signed =
      action === 'reject'
        ? generateSignedRejectCode({
            phone: targetPhone,
            amount: targetAmount,
            ref: targetRef,
            kind,
            expiryMinutes: ttlMin,
          })
        : generateSignedAmountCode({
            phone: targetPhone,
            amount: targetAmount,
            ref: targetRef,
            expiryMinutes: ttlMin,
          });
    const displayPhone = formatPhoneDisplay(targetPhone);
    const entry: GeneratedCodeEntry = {
      id: `${kind}_${action}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: signed.code,
      normalizedCode: signed.normalizedCode,
      kind,
      action,
      phone: displayPhone,
      normalizedPhone: signed.normalizedPhone,
      amount: signed.roundedAmount,
      taxAmount: kind === 'withdrawal' ? Math.round(signed.roundedAmount * 0.1) : undefined,
      ref: targetRef.trim().toUpperCase(),
      normalizedRef: signed.normalizedRef,
      expiryUnix: signed.expiryUnix,
      expiryMinutesSinceEpoch: signed.expiryMinutesSinceEpoch,
      createdAt: Date.now(),
      txId: prefill?.txId,
    };
    saveCodeToLedger(entry);
    recordUsedPhone(displayPhone);
    syncGeneratedCode(entry).catch(() => {});
    const actionType =
      action === 'reject'
        ? kind === 'recharge'
          ? 'RECHARGE_REJECT_CODE_GENERATED'
          : 'WITHDRAW_REJECT_CODE_GENERATED'
        : kind === 'recharge'
        ? 'RECHARGE_CODE_GENERATED'
        : 'WITHDRAW_RELEASE_CODE_GENERATED';
    const audit = appendAuditLog({
      phone: displayPhone,
      actionType,
      description: `Signed ${action.toUpperCase()} ${kind} code ${entry.code} (${ttlMin}m expiry) for ETB ${entry.amount} (Ref: ${entry.ref})`,
      metadata: { code: entry.code, amount: entry.amount, ref: entry.ref, expiryMinutes: ttlMin, action },
    });
    syncAuditLog(audit).catch(() => {});
    setLatestCode(entry);
    onCodeGenerated(entry);
  };

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const effectiveTtl = kind === 'withdrawal' ? WITHDRAW_VERIFY_TTL_MINUTES : expiryMinutes;
      issueVerifyCode(phone, numericAmount, ref, effectiveTtl, codeAction);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate code.');
    }
  };

  const findMatchingWithdrawalTx = (targetRef: string, targetPhone: string, targetAmount: number) => {
    const normRef = normalizePaymentRef(targetRef || '');
    const normPhone = normalizePhoneDigits(targetPhone || '');
    if (normRef) {
      const byRef = transactions.find((tx) => {
        const txRef = normalizePaymentRef(
          tx.orderRef || tx.taxFtCode || tx.taxReference || tx.transactionId || ''
        );
        return txRef && txRef === normRef;
      });
      if (byRef) return byRef;
    }
    if (prefill?.txId && (!normRef || normalizePaymentRef(prefill.ref || '') === normRef)) {
      const byPrefill = transactions.find((tx) => tx.id === prefill.txId);
      if (byPrefill) return byPrefill;
    }
    if (normPhone && targetAmount > 0) {
      const matches = transactions.filter((tx) => {
        const status = String(tx.status || '').toLowerCase();
        if (status === 'rejected') return false;
        const txPhone = normalizePhoneDigits(tx.phone || tx.userPhone || tx.userId || '');
        return txPhone === normPhone && Math.round(Number(tx.amount) || 0) === Math.round(targetAmount);
      });
      const pendingMatch = matches.find((tx) => {
        const s = String(tx.status || '').toLowerCase();
        return s === 'pending' || s === 'tax_submitted';
      });
      return pendingMatch || matches[0];
    }
    return undefined;
  };

  const getPaidStatus = (targetRef: string, targetPhone: string, targetAmount: number): { paid: boolean; paidAt?: number; txId?: string } => {
    const normRef = normalizePaymentRef(targetRef || '');
    if (normRef && paidOrders[normRef]) {
      return { paid: true, paidAt: paidOrders[normRef].paidAt, txId: paidOrders[normRef].txId };
    }
    const tx = findMatchingWithdrawalTx(targetRef, targetPhone, targetAmount);
    if (tx) {
      const s = String(tx.status || '').toLowerCase();
      if (s === 'successful' || s === 'approved' || tx.paidAt) {
        return { paid: true, paidAt: tx.paidAt || undefined, txId: tx.id };
      }
    }
    return { paid: false, txId: tx?.id };
  };

  const hasGeneratedCodeForRef = (targetRef: string) => {
    const normRef = normalizePaymentRef(targetRef || '');
    if (!normRef) return false;
    return generatedCodes.some(
      (g) => g.kind === 'withdrawal' && g.action !== 'reject' && normalizePaymentRef(g.ref) === normRef
    );
  };

  const handleMarkOrderPaid = async (params: {
    ref: string;
    phone: string;
    amount: number;
    netAmount?: number;
    accountNumber?: string;
    fullName?: string;
    code?: string;
  }) => {
    const normRef = normalizePaymentRef(params.ref || '');
    if (!normRef) return;
    setMarkingPaidRef(normRef);
    setError('');
    try {
      const matchedTx = findMatchingWithdrawalTx(normRef, params.phone, params.amount);
      const paidAt = Date.now();
      if (matchedTx?.id) {
        await updateDoc(doc(db, 'withdrawals', matchedTx.id), {
          status: 'successful',
          paidAt,
          orderRef: matchedTx.orderRef || normRef,
        });
      }
      const next = markWithdrawalOrderPaid({
        ref: normRef,
        phone: formatPhoneDisplay(params.phone) || params.phone,
        amount: params.amount,
        netAmount: params.netAmount,
        accountNumber: params.accountNumber,
        fullName: params.fullName,
        paidAt,
        code: params.code,
        txId: matchedTx?.id,
      });
      setPaidOrders(next);
      const audit = appendAuditLog({
        userId: matchedTx?.userId,
        phone: formatPhoneDisplay(params.phone) || params.phone,
        actionType: 'WITHDRAWAL_MARKED_PAID',
        description: `Marked verified withdrawal order ${normRef} as PAID (ETB ${(params.netAmount ?? params.amount).toLocaleString()}).`,
        metadata: { ref: normRef, txId: matchedTx?.id, amount: params.amount, netAmount: params.netAmount },
      });
      syncAuditLog(audit).catch(() => {});
      onMarkOrderPaid?.({ ref: normRef, txId: matchedTx?.id, paidAt });
    } catch (err: any) {
      setError(err?.message || 'Could not mark withdrawal as paid.');
    } finally {
      setMarkingPaidRef(null);
    }
  };

  return (
    <div className="space-y-4">
      {kind === 'withdrawal' && (
        <div className="bg-slate-900/90 border border-amber-500/30 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-amber-400" />
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                Verify User Withdrawal Order Code (30 Min)
              </h3>
            </div>
            <span className="text-[10px] font-bold text-amber-300">Auto-fills 10m Verify</span>
          </div>

          <textarea
            value={orderInput}
            onChange={(e) => {
              setOrderInput(e.target.value);
              if (e.target.value.includes('W-') || e.target.value.includes('WD-ORD-')) {
                handleDecodeOrder(e.target.value);
              }
            }}
            rows={2}
            placeholder="Paste user's W-... order code or full message from Customer Service chat"
            className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-[11px] font-mono text-white outline-none focus:border-amber-500"
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleDecodeOrder()}
              className="flex-1 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black uppercase cursor-pointer"
            >
              Decode & Verify Order Code
            </button>
            {orderInput && (
              <button
                type="button"
                onClick={() => {
                  setOrderInput('');
                  setDecodedOrder(null);
                }}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {decodedOrder && decodedOrder.data && (() => {
            const d = decodedOrder.data;
            const liveExpired = Math.floor(tickMs / 1000) > d.expiryUnix;
            const validNow = decodedOrder.valid && !liveExpired;
            const paidStatus = getPaidStatus(d.ref, d.phone, d.amount);
            const codeIssued =
              hasGeneratedCodeForRef(d.ref) ||
              (latestCode?.action !== 'reject' &&
                normalizePaymentRef(latestCode?.ref || '') === normalizePaymentRef(d.ref));
            const isBusy = markingPaidRef === normalizePaymentRef(d.ref);
            return (
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  paidStatus.paid
                    ? 'bg-sky-500/10 border-sky-500/40'
                    : validNow
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : 'bg-rose-500/10 border-rose-500/30'
                }`}
              >
                {paidStatus.paid && (
                  <div className="p-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-200 flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      ALREADY PAID — Do not send payment again
                    </span>
                    {paidStatus.paidAt && (
                      <span className="text-[9px] font-mono text-emerald-100/80 shrink-0">
                        {new Date(paidStatus.paidAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-black uppercase tracking-wider ${
                      paidStatus.paid
                        ? 'text-sky-300'
                        : validNow
                        ? 'text-emerald-300'
                        : 'text-rose-300'
                    }`}
                  >
                    {paidStatus.paid
                      ? 'Withdrawal Order Paid'
                      : validNow
                      ? 'Valid Withdrawal Order'
                      : 'Order Expired (30 Min Limit)'}
                  </span>
                  <span className="font-mono text-[11px] font-black text-white">
                    {paidStatus.paid ? 'PAID' : validNow ? `${formatCountdownMMSS(d.expiryUnix, tickMs)} left` : 'EXPIRED'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase block">Full Name</span>
                    <span className="font-black text-white">{d.fullName || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase block">Phone</span>
                    <span className="font-mono font-bold text-slate-200">{d.phone || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase block">Bank</span>
                    <span className="font-bold text-amber-300">{d.bankName || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase block">Order Ref</span>
                    <span className="font-mono font-bold text-white">{d.ref}</span>
                  </div>
                  <div className="col-span-2 p-2.5 rounded-lg bg-slate-950/80 border border-white/10 flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[9px] text-slate-400 uppercase block">Account Number</span>
                      <span className="font-mono text-sm font-black text-amber-300">{d.accountNumber || 'N/A'}</span>
                    </div>
                    {d.accountNumber && <CopyChip text={d.accountNumber} label="Copy Account" />}
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase block">Gross Withdrawal</span>
                    <span className="font-bold text-white">ETB {d.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 uppercase block">Fee ({d.wallet === 'INCOME' ? '10%' : '0%'})</span>
                    <span className="font-bold text-rose-300">-ETB {d.feeAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="col-span-2 pt-1.5 border-t border-white/10 flex items-center justify-between">
                    <span className="text-[10px] font-black text-slate-200 uppercase">Net Payout (After Fee)</span>
                    <span className="font-mono text-sm font-black text-emerald-300">
                      ETB {d.netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {!paidStatus.paid && validNow && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          try {
                            issueVerifyCode(d.phone, d.amount, d.ref, WITHDRAW_VERIFY_TTL_MINUTES, 'approve');
                          } catch (err: any) {
                            setError(err?.message || 'Failed to generate 10-min verify code.');
                          }
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Key className="w-3.5 h-3.5 shrink-0" />
                        {codeIssued ? 'Regenerate Verify Code' : 'Generate Verify Code'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          try {
                            issueVerifyCode(d.phone, d.amount, d.ref, WITHDRAW_VERIFY_TTL_MINUTES, 'reject');
                          } catch (err: any) {
                            setError(err?.message || 'Failed to generate reject code.');
                          }
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        Generate Reject Code
                      </button>
                    </div>

                    {codeIssued && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleMarkOrderPaid({
                            ref: d.ref,
                            phone: d.phone,
                            amount: d.amount,
                            netAmount: d.netAmount,
                            accountNumber: d.accountNumber,
                            fullName: d.fullName,
                            code: latestCode?.code,
                          })
                        }
                        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        {isBusy ? 'Marking as Paid...' : 'Paid (Mark Payment Complete)'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {decodedOrder && !decodedOrder.data && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold">
              {decodedOrder.reason || 'Invalid withdrawal order code.'}
            </div>
          )}
        </div>
      )}

      <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Key className={`w-4 h-4 ${kind === 'recharge' ? 'text-emerald-400' : 'text-amber-400'}`} />
            <h3 className="text-sm font-black text-white">
              {kind === 'recharge' ? 'Recharge Code Generator' : 'Withdrawal Verify Code Generator (10 Min)'}
            </h3>
          </div>
          <span className="text-[10px] font-bold text-slate-400">
            {kind === 'withdrawal' ? '10-Min TTL' : 'SHA-256 + Base36'}
          </span>
        </div>

        <form onSubmit={handleGenerate} className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950/90 border border-white/10 rounded-xl">
            <button
              type="button"
              onClick={() => setCodeAction('approve')}
              className={`py-2 rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer ${
                codeAction === 'approve'
                  ? kind === 'recharge'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Approve Code
            </button>
            <button
              type="button"
              onClick={() => setCodeAction('reject')}
              className={`py-2 rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer ${
                codeAction === 'reject'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Reject Code
            </button>
          </div>

          <AdminPhonePicker
            value={phone}
            onChange={setPhone}
            users={users}
            transactions={transactions}
            generatedCodes={generatedCodes}
            label="User Phone Number"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                {kind === 'recharge' ? 'Deposit Amount (ETB)' : 'Withdrawal Amount (ETB)'}
              </label>
              <input
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 1500"
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Expiry Time
              </label>
              {kind === 'withdrawal' ? (
                <div className="w-full px-3 py-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs font-black text-amber-300">
                  10 minutes (Fixed)
                </div>
              ) : (
                <select
                  value={expiryMinutes}
                  onChange={(e) => setExpiryMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-blue-500"
                >
                  {EXPIRY_PRESETS.map((p) => (
                    <option key={p.minutes} value={p.minutes}>
                      {p.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {kind === 'withdrawal' && numericAmount > 0 && (
            <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center justify-between text-xs">
              <span className="text-amber-200 font-bold">10% Fee / Net Payout</span>
              <span className="font-black text-amber-300">
                -{taxPreview.toLocaleString()} / ETB {(numericAmount - taxPreview).toLocaleString()}
              </span>
            </div>
          )}

          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
              {kind === 'recharge' ? 'Payment Reference / FT Code' : 'Withdrawal Order Ref'}
            </label>
            <input
              type="text"
              value={ref}
              onChange={(e) => setRef(e.target.value.toUpperCase())}
              placeholder={kind === 'recharge' ? 'e.g. FT2612345678' : 'e.g. WD1234AB9Z'}
              className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-mono font-bold text-white outline-none focus:border-blue-500"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold">
              {error}
            </div>
          )}

          <button
            type="submit"
            className={`w-full py-2.5 rounded-xl text-xs font-black text-white flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              codeAction === 'reject'
                ? 'bg-rose-600 hover:bg-rose-500'
                : kind === 'recharge'
                ? 'bg-emerald-600 hover:bg-emerald-500'
                : 'bg-amber-600 hover:bg-amber-500'
            }`}
          >
            {codeAction === 'reject' ? <X className="w-3.5 h-3.5" /> : <Key className="w-3.5 h-3.5" />}
            <span>
              {codeAction === 'reject'
                ? `Generate ${kind === 'recharge' ? 'Deposit' : 'Withdrawal'} Reject Code`
                : 'Generate Verification Code'}
            </span>
          </button>
        </form>

        {latestCode && (() => {
          const isReject = latestCode.action === 'reject';
          const paidStatus =
            kind === 'withdrawal' && !isReject
              ? getPaidStatus(latestCode.ref, latestCode.phone, latestCode.amount)
              : { paid: false };
          const isBusy = markingPaidRef === normalizePaymentRef(latestCode.ref);
          return (
            <div
              className={`mt-4 p-3.5 rounded-xl bg-slate-950/70 border space-y-3 ${
                isReject ? 'border-rose-500/40' : 'border-emerald-500/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div
                    className={`text-[10px] font-black uppercase tracking-wider ${
                      isReject ? 'text-rose-300' : 'text-emerald-300'
                    }`}
                  >
                    {isReject ? 'Reject Code Ready' : 'Signed Code Ready'}
                  </div>
                  <div className="font-mono text-lg font-black text-white tracking-widest mt-0.5">
                    {latestCode.code}
                  </div>
                  <div className="text-[10px] text-slate-300 mt-0.5">
                    {latestCode.phone} • ETB {latestCode.amount.toLocaleString()} • {formatExpiryRemaining(latestCode.expiryUnix)}
                  </div>
                </div>
                <CopyChip text={latestCode.code} label="Copy Code" />
              </div>

              {kind === 'withdrawal' && !isReject && (
                paidStatus.paid ? (
                  <div className="w-full py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-black uppercase flex items-center justify-center gap-1.5">
                    <Check className="w-4 h-4" />
                    Paid — Payment Recorded
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      handleMarkOrderPaid({
                        ref: latestCode.ref,
                        phone: latestCode.phone,
                        amount: latestCode.amount,
                        netAmount: latestCode.amount - (latestCode.taxAmount || 0),
                        code: latestCode.code,
                      })
                    }
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    {isBusy ? 'Marking as Paid...' : 'Paid (Mark Payment Complete)'}
                  </button>
                )
              )}
            </div>
          );
        })()}
      </div>

      <GeneratedCodeLedger
        kind={kind}
        entries={generatedCodes}
        usedCodes={usedCodes}
        title={kind === 'recharge' ? 'Generated Deposit Code Ledger' : 'Generated Release Code Ledger'}
      />
    </div>
  );
};

// ============================================================================
// 4. Gift Codes Desk (Phone-bound or Custom + user.pendingGiftCodes)
// ============================================================================
interface GiftCodesDeskProps {
  users: any[];
  transactions: any[];
  onRefresh?: () => void;
}

export const GiftCodesDesk: React.FC<GiftCodesDeskProps> = ({ users, transactions, onRefresh }) => {
  const [phone, setPhone] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [amount, setAmount] = useState('100');
  const [maxUses, setMaxUses] = useState('1');
  const [expiryMinutes, setExpiryMinutes] = useState<number>(10080);
  const [note, setNote] = useState('');
  const [codes, setCodes] = useState<IssuedGiftCode[]>(() => getIssuedGiftCodes());
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const numAmount = Math.round(Number(amount) || 0);
    if (numAmount <= 0) {
      setErr('Gift amount must be greater than zero.');
      return;
    }
    const finalCode = (customCode.trim() || createRandomGiftCode('EO')).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (finalCode.length < 3) {
      setErr('Gift code must be at least 3 characters.');
      return;
    }
    const boundNorm = phone.trim() ? normalizePhoneDigits(phone) : '';
    const displayPhone = boundNorm ? formatPhoneDisplay(phone) : undefined;
    const expiryUnix = Math.floor(Date.now() / 1000) + expiryMinutes * 60;

    const entry: IssuedGiftCode = {
      id: `gc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: finalCode,
      normalizedCode: normalizeCodeKey(finalCode),
      amount: numAmount,
      boundPhone: displayPhone,
      normalizedPhone: boundNorm || undefined,
      maxUses: boundNorm ? 1 : Math.max(1, Math.round(Number(maxUses) || 1)),
      usedCount: 0,
      claimedByPhones: [],
      expiryUnix,
      createdAt: Date.now(),
      note: note.trim() || undefined,
      active: true,
    };

    const next = saveIssuedGiftCode(entry);
    setCodes(next);
    if (displayPhone) recordUsedPhone(displayPhone);

    // Also attach to matching user.pendingGiftCodes for offline claim
    if (boundNorm) {
      const targetUser = users.find((u) => normalizePhoneDigits(u.phone || u.id) === boundNorm);
      if (targetUser?.id) {
        try {
          await updateDoc(doc(db, 'users', targetUser.id), {
            pendingGiftCodes: arrayUnion({
              code: entry.code,
              amount: entry.amount,
              expiryUnix: entry.expiryUnix,
              note: entry.note || 'Admin Gift',
              createdAt: entry.createdAt,
            }),
          });
        } catch {
          // ignore
        }
      }
    }

    // Mirror into promo_codes for backwards compatibility
    try {
      await setDoc(doc(db, 'promo_codes', finalCode), {
        code: finalCode,
        amount: numAmount,
        boundPhone: displayPhone || null,
        normalizedPhone: boundNorm || null,
        maxUses: entry.maxUses,
        usedCount: 0,
        active: true,
        expiryUnix,
        createdAt: Date.now(),
      });
    } catch {
      // ignore
    }

    syncGiftCode(entry).catch(() => {});
    const audit = appendAuditLog({
      phone: displayPhone,
      actionType: 'GIFT_CODE_CREATED',
      description: `Issued gift code ${finalCode} for ETB ${numAmount}${displayPhone ? ` bound to ${displayPhone}` : ` (max ${entry.maxUses} uses)`}.`,
    });
    syncAuditLog(audit).catch(() => {});

    setMsg(`Created gift code ${finalCode} (ETB ${numAmount})`);
    setCustomCode('');
    setNote('');
    onRefresh?.();
  };

  const handleDelete = async (entry: IssuedGiftCode) => {
    const next = removeIssuedGiftCode(entry.id);
    setCodes(next);
    try {
      await deleteDoc(doc(db, 'promo_codes', entry.code));
    } catch {
      // ignore
    }
    deleteGiftCodeRemote(entry.id).catch(() => {});
    const audit = appendAuditLog({
      phone: entry.boundPhone,
      actionType: 'GIFT_CODE_DELETED',
      description: `Removed gift code ${entry.code}.`,
    });
    syncAuditLog(audit).catch(() => {});
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-4">
        <div className="flex items-center gap-2 mb-3">
          <Gift className="w-4 h-4 text-pink-400" />
          <h3 className="text-sm font-black text-white">Issue Gift Code</h3>
        </div>
        <form onSubmit={handleCreate} className="space-y-3">
          <AdminPhonePicker
            value={phone}
            onChange={setPhone}
            users={users}
            transactions={transactions}
            giftCodes={codes}
            label="Bind to User Phone (optional for custom multi-use)"
            placeholder="Leave blank for general gift code"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Custom Code (optional)
              </label>
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                placeholder="Auto-generate"
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-mono font-bold text-white outline-none focus:border-pink-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Reward (ETB)
              </label>
              <input
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-pink-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Expiry
              </label>
              <select
                value={expiryMinutes}
                onChange={(e) => setExpiryMinutes(Number(e.target.value))}
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-pink-500"
              >
                {EXPIRY_PRESETS.map((p) => (
                  <option key={p.minutes} value={p.minutes}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!phone.trim() && (
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                  Max Uses
                </label>
                <input
                  type="number"
                  min="1"
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-pink-500"
                />
              </div>
            )}
            <div className={!phone.trim() ? '' : 'sm:col-span-2'}>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Note (optional)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Loyalty bonus"
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs text-white outline-none focus:border-pink-500"
              />
            </div>
          </div>

          {err && <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold">{err}</div>}
          {msg && <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">{msg}</div>}

          <button
            type="submit"
            className="w-full py-2.5 bg-pink-600 hover:bg-pink-500 rounded-xl text-xs font-black text-white cursor-pointer transition-colors"
          >
            Create & Sync Gift Code
          </button>
        </form>
      </div>

      <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-4">
        <h4 className="text-xs font-black uppercase tracking-wider text-white mb-3">
          Issued Gift Codes ({codes.length})
        </h4>
        {codes.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">No gift codes issued yet.</div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {codes.map((gc) => {
              const expired = gc.expiryUnix && Math.floor(Date.now() / 1000) > gc.expiryUnix;
              const status = !gc.active || gc.usedCount >= gc.maxUses ? 'USED' : expired ? 'EXPIRED' : 'ACTIVE';
              return (
                <div
                  key={gc.id}
                  className="p-3 bg-slate-950/70 border border-white/10 rounded-xl flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-black text-white">{gc.code}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[9px] font-black ${
                          status === 'ACTIVE'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : status === 'USED'
                            ? 'bg-blue-500/20 text-blue-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {status}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap gap-x-3">
                      <span>ETB <strong className="text-emerald-300">{gc.amount}</strong></span>
                      <span>Bound: <strong className="text-slate-200">{gc.boundPhone || 'Any user'}</strong></span>
                      <span>Uses: {gc.usedCount}/{gc.maxUses}</span>
                      <span>{formatExpiryRemaining(gc.expiryUnix)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CopyChip text={gc.code} />
                    <button
                      type="button"
                      onClick={() => handleDelete(gc)}
                      className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 5. Unlock & Order Completion Codes Desk (TL, NR, ORD)
// ============================================================================
interface UnlockOrderCodesDeskProps {
  users: any[];
  transactions: any[];
}

export const UnlockOrderCodesDesk: React.FC<UnlockOrderCodesDeskProps> = ({ users, transactions }) => {
  const [prefix, setPrefix] = useState<'TL' | 'NR' | 'ORD'>('TL');
  const [phone, setPhone] = useState('');
  const [orderNumber, setOrderNumber] = useState('1');
  const [resetCycle, setResetCycle] = useState(false);
  const [expiryMinutes, setExpiryMinutes] = useState<number>(1440);
  const [codes, setCodes] = useState<IssuedUnlockCode[]>(() => getUnlockCodes());
  const [usedCodes] = useState<string[]>(() => getUsedCodes());
  const [latest, setLatest] = useState<IssuedUnlockCode | null>(null);
  const [err, setErr] = useState('');

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      if (isForbiddenUniversalPhone(phone)) {
        throw new Error('Universal or ALL codes are disabled. Select or enter a specific user phone number.');
      }
      const extraParam = prefix === 'ORD' ? (resetCycle ? 'RESET_ALL' : `ORDER_${orderNumber.trim() || '1'}`) : prefix;
      const signed = generateUnlockCode({
        phone,
        prefix,
        expiryMinutes,
        extraParam,
      });
      const displayPhone = formatPhoneDisplay(phone);
      const entry: IssuedUnlockCode = {
        id: `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        code: signed.code,
        normalizedCode: signed.normalizedCode,
        prefix,
        phone: displayPhone,
        normalizedPhone: signed.normalizedPhone,
        extraParam: signed.extraParam,
        expiryUnix: signed.expiryUnix,
        expiryMinutesSinceEpoch: signed.expiryMinutesSinceEpoch,
        createdAt: Date.now(),
      };
      const next = saveUnlockCode(entry);
      setCodes(next);
      recordUsedPhone(displayPhone);
      syncUnlockCode(entry).catch(() => {});
      const audit = appendAuditLog({
        phone: displayPhone,
        actionType: `UNLOCK_CODE_${prefix}_GENERATED`,
        description: `Generated phone-bound ${prefix} code ${entry.code} (${entry.extraParam}) for ${displayPhone}.`,
      });
      syncAuditLog(audit).catch(() => {});
      setLatest(entry);
    } catch (eObj: any) {
      setErr(eObj?.message || 'Could not generate unlock code.');
    }
  };

  const visibleCodes = codes.filter((c) => c.prefix !== 'WS');

  return (
    <div className="space-y-4">
      <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-4">
        <div className="flex items-center gap-2 mb-3">
          <Unlock className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-black text-white">Unlock & Order Completion Codes</h3>
        </div>
        <p className="text-[11px] text-slate-400 mb-3">
          Strict phone pre-binding is enforced — codes work only for the bound phone number across any device.
        </p>

        <form onSubmit={handleGenerate} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'TL' as const, label: 'TL • Tax Lock' },
              { id: 'NR' as const, label: 'NR • Next Round' },
              { id: 'ORD' as const, label: 'ORD • Order Done' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPrefix(item.id)}
                className={`py-2 px-2 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                  prefix === item.id
                    ? 'bg-cyan-600/25 border-cyan-500 text-cyan-200'
                    : 'bg-slate-950 border-white/10 text-slate-400 hover:bg-white/5'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <AdminPhonePicker
            value={phone}
            onChange={setPhone}
            users={users}
            transactions={transactions}
            unlockCodes={codes}
            label="Bound User Phone Number (Required)"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Expiry Time
              </label>
              <select
                value={expiryMinutes}
                onChange={(e) => setExpiryMinutes(Number(e.target.value))}
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-cyan-500"
              >
                {EXPIRY_PRESETS.map((p) => (
                  <option key={p.minutes} value={p.minutes}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            {prefix === 'ORD' && (
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                  Order Stage / Action
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={resetCycle}
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    placeholder="Order #"
                    className="flex-1 px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white disabled:opacity-40 outline-none focus:border-cyan-500"
                  />
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-amber-300 whitespace-nowrap cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetCycle}
                      onChange={(e) => setResetCycle(e.target.checked)}
                    />
                    Reset Cycle
                  </label>
                </div>
              </div>
            )}
          </div>

          {err && <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold">{err}</div>}

          <button
            type="submit"
            className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-500 rounded-xl text-xs font-black text-white cursor-pointer"
          >
            Generate {prefix} Code
          </button>
        </form>

        {latest && (
          <div className="mt-4 p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-black uppercase text-cyan-300">
                {latest.prefix} Code Ready ({latest.extraParam})
              </div>
              <div className="font-mono text-base font-black text-white tracking-wider mt-0.5">
                {latest.code}
              </div>
              <div className="text-[10px] text-slate-300">Bound to {latest.phone} • {formatExpiryRemaining(latest.expiryUnix)}</div>
            </div>
            <CopyChip text={latest.code} label="Copy" />
          </div>
        )}
      </div>

      <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-4">
        <h4 className="text-xs font-black uppercase tracking-wider text-white mb-3">
          Active & Used Unlock Codes ({visibleCodes.length})
        </h4>
        {visibleCodes.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">No unlock codes generated yet.</div>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {visibleCodes.map((c) => {
              const status = getCodeStatus(c, usedCodes);
              return (
                <div
                  key={c.id}
                  className="p-3 bg-slate-950/70 border border-white/10 rounded-xl flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-black text-white">{c.code}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[9px] font-black ${
                          status === 'ACTIVE'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : status === 'USED'
                            ? 'bg-blue-500/20 text-blue-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {status}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      {c.phone} • {c.extraParam} • {formatExpiryRemaining(c.expiryUnix)}
                    </div>
                  </div>
                  <CopyChip text={c.code} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 6. White-Screen Lockout Tool (WS codes + per-user lock/restore)
// ============================================================================
interface WhiteScreenLockoutDeskProps {
  users: any[];
  transactions: any[];
  onUsersChanged?: () => void;
}

export const WhiteScreenLockoutDesk: React.FC<WhiteScreenLockoutDeskProps> = ({
  users,
  transactions,
  onUsersChanged,
}) => {
  const [phone, setPhone] = useState('');
  const [reason, setReason] = useState('Security review required. Please contact support.');
  const [expiryMinutes, setExpiryMinutes] = useState<number>(1440);
  const [codes, setCodes] = useState<IssuedUnlockCode[]>(() => getUnlockCodes());
  const [latest, setLatest] = useState<IssuedUnlockCode | null>(null);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');

  const handleGenerateWsCode = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const signed = generateUnlockCode({
        phone,
        prefix: 'WS',
        expiryMinutes,
        extraParam: 'UNLOCK',
      });
      const displayPhone = formatPhoneDisplay(phone);
      const entry: IssuedUnlockCode = {
        id: `ws_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        code: signed.code,
        normalizedCode: signed.normalizedCode,
        prefix: 'WS',
        phone: displayPhone,
        normalizedPhone: signed.normalizedPhone,
        extraParam: 'UNLOCK',
        expiryUnix: signed.expiryUnix,
        expiryMinutesSinceEpoch: signed.expiryMinutesSinceEpoch,
        createdAt: Date.now(),
        reason: reason.trim() || undefined,
      };
      setCodes(saveUnlockCode(entry));
      recordUsedPhone(displayPhone);
      syncUnlockCode(entry).catch(() => {});
      const audit = appendAuditLog({
        phone: displayPhone,
        actionType: 'WS_CODE_GENERATED',
        description: `Generated WS lockout unlock code ${entry.code} for ${displayPhone}.`,
      });
      syncAuditLog(audit).catch(() => {});
      setLatest(entry);
    } catch (eObj: any) {
      setErr(eObj?.message || 'Could not generate WS code.');
    }
  };

  const toggleUserLock = async (user: any, lock: boolean) => {
    if (isAdminExemptPhone(user.phone || user.id)) return;
    const expiryUnix = lock ? Math.floor(Date.now() / 1000) + expiryMinutes * 60 : null;
    try {
      await updateDoc(doc(db, 'users', user.id), {
        whiteScreenLocked: lock,
        lockoutReason: lock ? reason.trim() || 'Account temporarily locked by administration.' : '',
        lockoutExpiryUnix: expiryUnix,
      });
    } catch {
      // ignore
    }
    syncUserSnapshot({
      id: user.id,
      phone: user.phone,
      whiteScreenLocked: lock,
      lockoutReason: lock ? reason.trim() : '',
      lockoutExpiryUnix: expiryUnix,
    }).catch(() => {});
    const audit = appendAuditLog({
      userId: user.id,
      phone: user.phone,
      actionType: lock ? 'USER_LOCKOUT_ENABLED' : 'USER_LOCKOUT_RESTORED',
      description: lock
        ? `Locked user ${user.phone} (White-Screen Lockout). Reason: ${reason.trim() || 'Manual lock'}`
        : `Restored user ${user.phone} from White-Screen Lockout.`,
    });
    syncAuditLog(audit).catch(() => {});
    onUsersChanged?.();
  };

  const filteredUsers = users.filter((u) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return String(u.phone || '').toLowerCase().includes(q) || String(u.name || '').toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4">
      <div className="bg-slate-900/80 border border-rose-500/20 rounded-2xl p-4">
        <div className="flex items-center gap-2 mb-3">
          <AlertTriangle className="w-4 h-4 text-rose-400" />
          <h3 className="text-sm font-black text-white">White-Screen Lockout Tool (WS)</h3>
        </div>
        <form onSubmit={handleGenerateWsCode} className="space-y-3">
          <AdminPhonePicker
            value={phone}
            onChange={setPhone}
            users={users}
            transactions={transactions}
            unlockCodes={codes}
            label="Target User Phone Number"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Lockout Reason (optional)
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs text-white outline-none focus:border-rose-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                Expiration
              </label>
              <select
                value={expiryMinutes}
                onChange={(e) => setExpiryMinutes(Number(e.target.value))}
                className="w-full px-3 py-2.5 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-rose-500"
              >
                {EXPIRY_PRESETS.map((p) => (
                  <option key={p.minutes} value={p.minutes}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {err && <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold">{err}</div>}
          <button
            type="submit"
            className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 rounded-xl text-xs font-black text-white cursor-pointer"
          >
            Generate WS Unlock Code
          </button>
        </form>

        {latest && (
          <div className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-black uppercase text-rose-300">WS Code Ready</div>
              <div className="font-mono text-base font-black text-white">{latest.code}</div>
              <div className="text-[10px] text-slate-300">{latest.phone} • {formatExpiryRemaining(latest.expiryUnix)}</div>
            </div>
            <CopyChip text={latest.code} label="Copy" />
          </div>
        )}
      </div>

      <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h4 className="text-xs font-black uppercase tracking-wider text-white">Direct Lock / Restore</h4>
          <div className="relative w-44">
            <Search className="w-3 h-3 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user..."
              className="w-full pl-7 pr-2 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-[11px] text-white outline-none"
            />
          </div>
        </div>
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {filteredUsers.map((u) => {
            const exempt = isAdminExemptPhone(u.phone || u.id);
            const locked = Boolean(u.whiteScreenLocked);
            return (
              <div key={u.id} className="p-3 bg-slate-950/70 border border-white/10 rounded-xl flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white flex items-center gap-2">
                    <span className="truncate">{u.phone || u.id}</span>
                    {exempt && (
                      <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 text-[9px] font-black">
                        ADMIN EXEMPT
                      </span>
                    )}
                    {locked && !exempt && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-black">
                        LOCKED
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {u.name || 'User'} {u.lockoutReason ? `• ${u.lockoutReason}` : ''}
                  </div>
                </div>
                {exempt ? (
                  <span className="text-[10px] font-bold text-slate-500">Protected</span>
                ) : locked ? (
                  <button
                    type="button"
                    onClick={() => toggleUserLock(u, false)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-black text-white cursor-pointer"
                  >
                    Restore
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleUserLock(u, true)}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-[10px] font-black text-white cursor-pointer"
                  >
                    Lock
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 7. Receiving Bank Accounts & Pricing Config Desk
// ============================================================================
export const ReceivingAccountsAndPricingDesk: React.FC = () => {
  const [config, setConfig] = useState<SystemConfigData>(() => getLocalSystemConfig());
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [type, setType] = useState<'bank' | 'wallet'>('bank');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    const ref = doc(db, 'system_config', 'pricing_branding');
    const unsub = onSnapshot(ref, (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<SystemConfigData>;
        const merged: SystemConfigData = {
          ...DEFAULT_SYSTEM_CONFIG,
          ...getLocalSystemConfig(),
          ...data,
          receivingAccounts: Array.isArray(data.receivingAccounts)
            ? data.receivingAccounts
            : getLocalSystemConfig().receivingAccounts,
          productOrderCosts: {
            ...DEFAULT_SYSTEM_CONFIG.productOrderCosts,
            ...(data.productOrderCosts || getLocalSystemConfig().productOrderCosts),
          },
        };
        setConfig(merged);
        saveLocalSystemConfig(merged);
      }
    });
    return () => unsub();
  }, []);

  const persist = async (next: SystemConfigData, auditDesc: string) => {
    const saved = saveLocalSystemConfig(next);
    setConfig(saved);
    try {
      await setDoc(doc(db, 'system_config', 'pricing_branding'), saved, { merge: true });
    } catch {
      // ignore
    }
    syncSystemConfig(saved).catch(() => {});
    const audit = appendAuditLog({
      actionType: 'SYSTEM_CONFIG_UPDATED',
      description: auditDesc,
    });
    syncAuditLog(audit).catch(() => {});
    setSavedMsg('Saved!');
    setTimeout(() => setSavedMsg(''), 2000);
  };

  const addAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankName.trim() || !accountNumber.trim()) return;
    const acc: ReceivingBankAccount = {
      id: `acc_${Date.now()}`,
      bankName: bankName.trim(),
      accountName: accountName.trim() || 'Receiving Account',
      accountNumber: accountNumber.trim(),
      active: true,
      type,
    };
    persist(
      { ...config, receivingAccounts: [acc, ...config.receivingAccounts] },
      `Added receiving account ${acc.bankName} (${acc.accountNumber}).`
    );
    setBankName('');
    setAccountName('');
    setAccountNumber('');
  };

  const removeAccount = (id: string) => {
    persist(
      { ...config, receivingAccounts: config.receivingAccounts.filter((a) => a.id !== id) },
      `Removed receiving account ${id}.`
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-black text-white">Rechargeable Bank Accounts &amp; Pricing Config</h3>
          </div>
          {savedMsg && <span className="text-[11px] font-bold text-emerald-300">{savedMsg}</span>}
        </div>

        <form onSubmit={addAccount} className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-4">
          <input
            type="text"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            placeholder="Bank / Wallet name"
            className="px-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-xs text-white outline-none"
          />
          <input
            type="text"
            value={accountName}
            onChange={(e) => setAccountName(e.target.value)}
            placeholder="Holder name"
            className="px-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-xs text-white outline-none"
          />
          <input
            type="text"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder="Account number"
            className="px-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-xs font-mono text-white outline-none"
          />
          <button
            type="submit"
            className="px-3 py-2 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-black text-white flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </form>

        <div className="flex gap-2 mb-3">
          {(['bank', 'wallet'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`px-3 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                type === t ? 'bg-blue-600 text-white' : 'bg-white/5 text-slate-400'
              }`}
            >
              {t === 'bank' ? 'Bank Account' : 'Mobile Wallet'}
            </button>
          ))}
        </div>

        <div className="space-y-2 mb-5">
          {config.receivingAccounts.length === 0 ? (
            <div className="p-3 bg-slate-950/60 rounded-xl text-[11px] text-slate-500 text-center">
              No rechargeable bank account added. Users will see &ldquo;Received account from customer support.&rdquo; with both Customer Support links in the Recharge Center.
            </div>
          ) : (
            config.receivingAccounts.map((acc) => (
              <div key={acc.id} className="p-3 bg-slate-950/70 border border-white/10 rounded-xl flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">{acc.bankName} — {acc.accountName}</div>
                  <div className="text-[11px] font-mono text-blue-300">{acc.accountNumber}</div>
                </div>
                <button
                  type="button"
                  onClick={() => removeAccount(acc.id)}
                  className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-white/10">
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Scaling Multiplier
            </label>
            <input
              type="number"
              step="0.1"
              min="0.1"
              value={config.scalingMultiplier}
              onChange={(e) => setConfig({ ...config, scalingMultiplier: Number(e.target.value) || 1 })}
              className="w-full px-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Branding Name
            </label>
            <input
              type="text"
              value={config.brandName}
              onChange={(e) => setConfig({ ...config, brandName: e.target.value })}
              className="w-full px-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Logo URL (optional)
            </label>
            <input
              type="text"
              value={config.brandLogoUrl || ''}
              onChange={(e) => setConfig({ ...config, brandLogoUrl: e.target.value })}
              placeholder="https://..."
              className="w-full px-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Monogram
            </label>
            <input
              type="text"
              maxLength={3}
              value={config.brandMonogram || 'SL'}
              onChange={(e) => setConfig({ ...config, brandMonogram: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-xs font-bold text-white"
            />
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-white/10 space-y-2.5">
          <div className="text-[10px] font-black uppercase text-slate-400">
            Support &amp; Community Telegram Links
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Telegram Support 1</label>
              <input
                type="text"
                value={config.telegramSupport1Url || ''}
                onChange={(e) => setConfig({ ...config, telegramSupport1Url: e.target.value })}
                placeholder="https://t.me/..."
                className="w-full px-2.5 py-2 bg-slate-950 border border-white/10 rounded-lg text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Telegram Support 2</label>
              <input
                type="text"
                value={config.telegramSupport2Url || ''}
                onChange={(e) => setConfig({ ...config, telegramSupport2Url: e.target.value })}
                placeholder="https://t.me/..."
                className="w-full px-2.5 py-2 bg-slate-950 border border-white/10 rounded-lg text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Telegram Channel</label>
              <input
                type="text"
                value={config.telegramChannelUrl || ''}
                onChange={(e) => setConfig({ ...config, telegramChannelUrl: e.target.value })}
                placeholder="https://t.me/..."
                className="w-full px-2.5 py-2 bg-slate-950 border border-white/10 rounded-lg text-xs text-white"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-white/10">
          <div className="text-[10px] font-black uppercase text-slate-400 mb-2">Product / Order Costs (ETB)</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Object.entries(config.productOrderCosts).map(([key, val]) => (
              <div key={key}>
                <label className="block text-[10px] text-slate-400 mb-0.5">{key}</label>
                <input
                  type="number"
                  min="0"
                  value={val}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      productOrderCosts: { ...config.productOrderCosts, [key]: Math.max(0, Number(e.target.value) || 0) },
                    })
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-xs font-bold text-white"
                />
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => persist(config, 'Updated pricing multiplier, order costs, and branding config.')}
          className="mt-4 w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 rounded-xl text-xs font-black text-white cursor-pointer"
        >
          Save Pricing & Branding Config
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 8. Audit Ledger Desk
// ============================================================================
export const AuditLedgerDesk: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogEntry[]>(() => getAuditLogs());
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        (l.phone || '').toLowerCase().includes(q) ||
        (l.userId || '').toLowerCase().includes(q) ||
        l.actionType.toLowerCase().includes(q) ||
        l.description.toLowerCase().includes(q)
    );
  }, [logs, search]);

  return (
    <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-violet-400" />
          <h3 className="text-sm font-black text-white">Audit Ledger ({filtered.length})</h3>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter phone / action..."
              className="pl-8 pr-3 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-xs text-white outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setLogs(getAuditLogs())}
            className="p-1.5 bg-white/5 hover:bg-white/10 rounded-lg text-slate-300 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">No audit entries recorded yet.</div>
      ) : (
        <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
          {filtered.map((entry) => (
            <div key={entry.id} className="p-3 bg-slate-950/70 border border-white/10 rounded-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[9px] font-black uppercase">
                  {entry.actionType}
                </span>
                <span className="text-[10px] text-slate-500">
                  {new Date(entry.timestamp).toLocaleString()}
                </span>
              </div>
              <div className="text-xs text-slate-200 mt-1">{entry.description}</div>
              {(entry.phone || entry.userId) && (
                <div className="text-[10px] text-slate-400 mt-1">
                  {entry.phone ? `Phone: ${entry.phone}` : ''}
                  {entry.phone && entry.userId ? ' • ' : ''}
                  {entry.userId ? `User ID: ${entry.userId}` : ''}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 9. User Quick Controls Modal (Balance +/-, Invites, Locked Amount, Password, Stage, Delete)
// ============================================================================
interface UserQuickControlsModalProps {
  user: any;
  onClose: () => void;
  onUpdated: () => void;
}

export const UserQuickControlsModal: React.FC<UserQuickControlsModalProps> = ({
  user,
  onClose,
  onUpdated,
}) => {
  const [balanceDelta, setBalanceDelta] = useState('100');
  const [inviteDelta, setInviteDelta] = useState('1');
  const [lockedDelta, setLockedDelta] = useState('100');
  const [newPassword, setNewPassword] = useState('');
  const [orderStage, setOrderStage] = useState(String(user.orderStage ?? user.currentOrderStage ?? 1));
  const [feedback, setFeedback] = useState('');

  const show = (text: string) => {
    setFeedback(text);
    setTimeout(() => setFeedback(''), 2500);
  };

  const adjustBalance = async (sign: 1 | -1) => {
    const delta = Math.abs(Number(balanceDelta) || 0) * sign;
    if (!delta) return;
    const ref = doc(db, 'users', user.id);
    const snap = await getDoc(ref);
    const cur = snap.exists() ? Number(snap.data().balance || 0) : Number(user.balance || 0);
    const next = Math.max(0, cur + delta);
    await updateDoc(ref, { balance: next });
    syncUserSnapshot({ id: user.id, phone: user.phone, balance: next }).catch(() => {});
    const audit = appendAuditLog({
      userId: user.id,
      phone: user.phone,
      actionType: 'USER_BALANCE_ADJUSTED',
      description: `Adjusted wallet balance by ${delta >= 0 ? '+' : ''}ETB ${delta} (${cur} -> ${next}).`,
    });
    syncAuditLog(audit).catch(() => {});
    show(`Balance updated to ETB ${next.toLocaleString()}`);
    onUpdated();
  };

  const adjustInvites = async (sign: 1 | -1) => {
    const count = Math.abs(Math.round(Number(inviteDelta) || 0));
    if (!count) return;
    const ref = doc(db, 'users', user.id);
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : user;
    const curCount = Number(data.invitedCount || 0);
    const curTeam: any[] = Array.isArray(data.teamEntries) ? data.teamEntries : [];
    const nextCount = Math.max(0, curCount + count * sign);
    let nextTeam = [...curTeam];
    if (sign === 1) {
      const prefixes = ['0911', '0912', '0913', '0921', '0922', '0930', '0944', '0966'];
      for (let i = 0; i < count; i++) {
        const suffix = String(Math.floor(100000 + Math.random() * 899999));
        nextTeam.push({
          phone: `${prefixes[Math.floor(Math.random() * prefixes.length)]}${suffix}`,
          joinedAt: Date.now() - Math.floor(Math.random() * 86400000 * 14),
          level: 'Intern',
          active: true,
        });
      }
    } else {
      nextTeam = nextTeam.slice(0, Math.max(0, nextTeam.length - count));
    }
    await updateDoc(ref, { invitedCount: nextCount, teamEntries: nextTeam });
    syncUserSnapshot({ id: user.id, phone: user.phone, invitedCount: nextCount }).catch(() => {});
    const audit = appendAuditLog({
      userId: user.id,
      phone: user.phone,
      actionType: 'USER_INVITES_ADJUSTED',
      description: `Adjusted invited count from ${curCount} to ${nextCount}.`,
    });
    syncAuditLog(audit).catch(() => {});
    show(`Invited count updated to ${nextCount}`);
    onUpdated();
  };

  const adjustLocked = async (sign: 1 | -1) => {
    const delta = Math.abs(Number(lockedDelta) || 0) * sign;
    if (!delta) return;
    const ref = doc(db, 'users', user.id);
    const snap = await getDoc(ref);
    const cur = snap.exists() ? Number(snap.data().lockedInviteAmount || 0) : Number(user.lockedInviteAmount || 0);
    const next = Math.max(0, cur + delta);
    await updateDoc(ref, { lockedInviteAmount: next });
    syncUserSnapshot({ id: user.id, phone: user.phone, lockedInviteAmount: next }).catch(() => {});
    const audit = appendAuditLog({
      userId: user.id,
      phone: user.phone,
      actionType: 'USER_LOCKED_AMOUNT_ADJUSTED',
      description: `Adjusted locked invite amount by ${delta >= 0 ? '+' : ''}ETB ${delta} (${cur} -> ${next}).`,
    });
    syncAuditLog(audit).catch(() => {});
    show(`Locked amount updated to ETB ${next.toLocaleString()}`);
    onUpdated();
  };

  const savePassword = async () => {
    if (newPassword.trim().length < 4) {
      show('Password must be at least 4 characters.');
      return;
    }
    await updateDoc(doc(db, 'users', user.id), { password: newPassword.trim() });
    const audit = appendAuditLog({
      userId: user.id,
      phone: user.phone,
      actionType: 'USER_PASSWORD_CHANGED',
      description: `Admin updated password for ${user.phone}.`,
    });
    syncAuditLog(audit).catch(() => {});
    setNewPassword('');
    show('Password updated.');
    onUpdated();
  };

  const saveOrderStage = async () => {
    const stage = Math.max(0, Math.round(Number(orderStage) || 0));
    await updateDoc(doc(db, 'users', user.id), { orderStage: stage, currentOrderStage: stage });
    syncUserSnapshot({ id: user.id, phone: user.phone, orderStage: stage }).catch(() => {});
    const audit = appendAuditLog({
      userId: user.id,
      phone: user.phone,
      actionType: 'USER_ORDER_STAGE_UPDATED',
      description: `Set order stage to ${stage} for ${user.phone}.`,
    });
    syncAuditLog(audit).catch(() => {});
    show(`Order stage set to ${stage}`);
    onUpdated();
  };

  const handleDeleteUser = async () => {
    if (isAdminExemptPhone(user.phone || user.id)) {
      show('Primary admin account cannot be deleted.');
      return;
    }
    await deleteDoc(doc(db, 'users', user.id));
    deleteUserRemote(user.id).catch(() => {});
    const audit = appendAuditLog({
      userId: user.id,
      phone: user.phone,
      actionType: 'USER_DELETED',
      description: `Deleted user account ${user.phone}.`,
    });
    syncAuditLog(audit).catch(() => {});
    onUpdated();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-white/15 rounded-3xl p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <UserCog className="w-5 h-5 text-blue-400" />
            <div>
              <h3 className="text-sm font-black text-white">Manage User</h3>
              <div className="text-[11px] text-slate-400">{user.phone || user.id}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {feedback && (
          <div className="mb-3 p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
            {feedback}
          </div>
        )}

        <div className="space-y-3">
          {/* Wallet balance */}
          <div className="p-3 bg-slate-950/70 border border-white/10 rounded-xl">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 mb-2">
              <span className="flex items-center gap-1"><DollarSign className="w-3.5 h-3.5 text-emerald-400" /> Wallet Balance</span>
              <span className="text-emerald-300">ETB {Number(user.balance || 0).toLocaleString()}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                value={balanceDelta}
                onChange={(e) => setBalanceDelta(e.target.value)}
                className="flex-1 px-2.5 py-2 bg-slate-900 border border-white/10 rounded-lg text-xs text-white"
              />
              <button type="button" onClick={() => adjustBalance(1)} className="px-3 py-2 bg-emerald-600 rounded-lg text-xs font-black text-white cursor-pointer">+</button>
              <button type="button" onClick={() => adjustBalance(-1)} className="px-3 py-2 bg-rose-600 rounded-lg text-xs font-black text-white cursor-pointer">−</button>
            </div>
          </div>

          {/* Invited count */}
          <div className="p-3 bg-slate-950/70 border border-white/10 rounded-xl">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 mb-2">
              <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5 text-blue-400" /> Invited Count</span>
              <span className="text-blue-300">{Number(user.invitedCount || 0)}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                value={inviteDelta}
                onChange={(e) => setInviteDelta(e.target.value)}
                className="flex-1 px-2.5 py-2 bg-slate-900 border border-white/10 rounded-lg text-xs text-white"
              />
              <button type="button" onClick={() => adjustInvites(1)} className="px-3 py-2 bg-blue-600 rounded-lg text-xs font-black text-white cursor-pointer">+</button>
              <button type="button" onClick={() => adjustInvites(-1)} className="px-3 py-2 bg-slate-700 rounded-lg text-xs font-black text-white cursor-pointer">−</button>
            </div>
          </div>

          {/* Locked invite amount */}
          <div className="p-3 bg-slate-950/70 border border-white/10 rounded-xl">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 mb-2">
              <span>Locked Invite Amount</span>
              <span className="text-amber-300">ETB {Number(user.lockedInviteAmount || 0).toLocaleString()}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                value={lockedDelta}
                onChange={(e) => setLockedDelta(e.target.value)}
                className="flex-1 px-2.5 py-2 bg-slate-900 border border-white/10 rounded-lg text-xs text-white"
              />
              <button type="button" onClick={() => adjustLocked(1)} className="px-3 py-2 bg-amber-600 rounded-lg text-xs font-black text-white cursor-pointer">+</button>
              <button type="button" onClick={() => adjustLocked(-1)} className="px-3 py-2 bg-slate-700 rounded-lg text-xs font-black text-white cursor-pointer">−</button>
            </div>
          </div>

          {/* Order stage */}
          <div className="p-3 bg-slate-950/70 border border-white/10 rounded-xl">
            <div className="text-[11px] font-bold text-slate-300 mb-2">Order Stage</div>
            <div className="flex gap-2">
              <input
                type="number"
                min="0"
                value={orderStage}
                onChange={(e) => setOrderStage(e.target.value)}
                className="flex-1 px-2.5 py-2 bg-slate-900 border border-white/10 rounded-lg text-xs text-white"
              />
              <button type="button" onClick={saveOrderStage} className="px-3 py-2 bg-cyan-600 rounded-lg text-xs font-black text-white cursor-pointer">
                Set Stage
              </button>
            </div>
          </div>

          {/* Change Password */}
          <div className="p-3 bg-slate-950/70 border border-white/10 rounded-xl">
            <div className="text-[11px] font-bold text-slate-300 mb-2">Change Password</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password"
                className="flex-1 px-2.5 py-2 bg-slate-900 border border-white/10 rounded-lg text-xs text-white"
              />
              <button type="button" onClick={savePassword} className="px-3 py-2 bg-indigo-600 rounded-lg text-xs font-black text-white cursor-pointer">
                Update
              </button>
            </div>
          </div>

          {!isAdminExemptPhone(user.phone || user.id) && (
            <button
              type="button"
              onClick={handleDeleteUser}
              className="w-full py-2.5 bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 rounded-xl text-xs font-black text-rose-300 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete User Account
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
