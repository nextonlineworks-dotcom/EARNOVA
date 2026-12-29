import React, { useState, useEffect } from 'react';
import { Lock, Unlock, ShieldCheck, X, Key } from 'lucide-react';
import { db, auth, getUserDocId } from '../lib/firebase';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import {
  appendAuditLog,
  getUsedCodes,
  isAdminExemptPhone,
  markCodeUsed,
  markUnlockCodeUsed,
  verifyUnlockCode,
} from '../utils/verificationEngine';
import { redeemUnlockCodeRemote, syncAuditLog } from '../utils/offlineSync';

interface WhiteScreenLockoutOverlayProps {
  userPhone?: string;
}

export const WhiteScreenLockoutOverlay: React.FC<WhiteScreenLockoutOverlayProps> = ({ userPhone }) => {
  const [locked, setLocked] = useState(false);
  const [reason, setReason] = useState('');
  const [expiryUnix, setExpiryUnix] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const uid = getUserDocId();
  const phone = userPhone || auth.currentUser?.phoneNumber || uid;
  const exempt = isAdminExemptPhone(phone);

  useEffect(() => {
    if (!uid || uid === 'guest' || exempt) {
      setLocked(false);
      return;
    }
    const unsub = onSnapshot(doc(db, 'users', uid), (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const exp = typeof data.lockoutExpiryUnix === 'number' ? data.lockoutExpiryUnix : null;
      const expired = exp !== null && Math.floor(Date.now() / 1000) > exp;
      setLocked(Boolean(data.whiteScreenLocked) && !expired);
      setReason(data.lockoutReason || 'Your account is temporarily locked pending administrative review.');
      setExpiryUnix(exp);
    });
    return () => unsub();
  }, [uid, exempt]);

  if (!locked || exempt) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = verifyUnlockCode({
      code,
      phone,
      prefix: 'WS',
      extraParam: 'UNLOCK',
      usedCodes: getUsedCodes(),
    });
    if (!res.valid || !res.matchedCode) {
      setMsg({ ok: false, text: res.reason || 'Invalid WS unlock code.' });
      return;
    }
    setBusy(true);
    try {
      markCodeUsed(res.matchedCode);
      markUnlockCodeUsed(res.matchedCode);
      await updateDoc(doc(db, 'users', uid), {
        whiteScreenLocked: false,
        lockoutReason: '',
        lockoutExpiryUnix: null,
      });
      redeemUnlockCodeRemote(res.matchedCode, false).catch(() => {});
      const audit = appendAuditLog({
        userId: uid,
        phone,
        actionType: 'WS_LOCKOUT_CLEARED_OFFLINE',
        description: `User unlocked White-Screen Lockout offline with ${res.formattedCode || res.matchedCode}.`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});
      setLocked(false);
    } catch {
      setMsg({ ok: false, text: 'Could not unlock account. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-white text-slate-900 flex items-center justify-center p-6">
      <div className="w-full max-w-sm bg-slate-50 border border-slate-200 rounded-3xl p-6 shadow-xl text-center space-y-5">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
          <Lock className="w-8 h-8" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-black tracking-tight text-slate-900">Access Restricted</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{reason}</p>
          {expiryUnix && (
            <p className="text-[10px] font-bold text-slate-400">
              Review window ends: {new Date(expiryUnix * 1000).toLocaleString()}
            </p>
          )}
        </div>
        <form onSubmit={handleUnlock} className="space-y-3 text-left">
          <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">
            Have a WS- Unlock Code?
          </label>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="WS-XXXXXXXXXX"
            className="w-full px-3.5 py-3 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-900 uppercase outline-none focus:border-blue-600"
          />
          {msg && (
            <p className={`text-[11px] font-bold ${msg.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
              {msg.text}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            <span>{busy ? 'Verifying...' : 'Unlock Account'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

interface UnlockCodeRedeemModalProps {
  isOpen: boolean;
  onClose: () => void;
  userPhone?: string;
}

export const UnlockCodeRedeemModal: React.FC<UnlockCodeRedeemModalProps> = ({
  isOpen,
  onClose,
  userPhone,
}) => {
  const [prefix, setPrefix] = useState<'TL' | 'NR' | 'ORD'>('NR');
  const [orderNum, setOrderNum] = useState('1');
  const [resetCycle, setResetCycle] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const uid = getUserDocId();
  const phone = userPhone || auth.currentUser?.phoneNumber || uid;

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const extraParam = prefix === 'ORD' ? (resetCycle ? 'RESET_ALL' : `ORDER_${orderNum.trim() || '1'}`) : prefix;
    const res = verifyUnlockCode({
      code,
      phone,
      prefix,
      extraParam,
      usedCodes: getUsedCodes(),
    });
    if (!res.valid || !res.matchedCode) {
      setMsg({ ok: false, text: res.reason || 'Invalid unlock code for this phone number.' });
      return;
    }
    setBusy(true);
    try {
      markCodeUsed(res.matchedCode);
      markUnlockCodeUsed(res.matchedCode);
      if (prefix === 'NR') {
        await updateDoc(doc(db, 'users', uid), { nextRoundUnlocked: true, nextRoundUnlockedAt: Date.now() });
      } else if (prefix === 'TL') {
        await updateDoc(doc(db, 'users', uid), { taxTimeLockCleared: true, taxTimeLockClearedAt: Date.now() });
      } else if (prefix === 'ORD') {
        const nextStage = resetCycle ? 0 : Math.max(1, Math.round(Number(orderNum) || 1));
        await updateDoc(doc(db, 'users', uid), {
          orderStage: nextStage,
          currentOrderStage: nextStage,
          lastOrderCodeAt: Date.now(),
        });
      }
      redeemUnlockCodeRemote(res.matchedCode, prefix === 'ORD').catch(() => {});
      const audit = appendAuditLog({
        userId: uid,
        phone,
        actionType: `UNLOCK_CODE_${prefix}_REDEEMED`,
        description: `Redeemed ${prefix} code ${res.formattedCode || res.matchedCode} (${extraParam}).`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});
      setMsg({ ok: true, text: `${prefix} code verified and applied!` });
      setCode('');
    } catch {
      setMsg({ ok: false, text: 'Could not apply code. Please retry.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Key className="w-5 h-5 text-blue-600" />
            <h3 className="text-sm font-black text-slate-900 uppercase">Unlock / Order Code</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-slate-100 text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: 'TL' as const, label: 'Tax Lock' },
            { id: 'NR' as const, label: 'Next Round' },
            { id: 'ORD' as const, label: 'Order Done' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPrefix(item.id);
                setMsg(null);
              }}
              className={`py-2 rounded-xl text-[10px] font-black uppercase cursor-pointer ${
                prefix === item.id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {prefix === 'ORD' && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              disabled={resetCycle}
              value={orderNum}
              onChange={(e) => setOrderNum(e.target.value)}
              placeholder="Order #"
              className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 disabled:opacity-40"
            />
            <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-700 cursor-pointer">
              <input type="checkbox" checked={resetCycle} onChange={(e) => setResetCycle(e.target.checked)} />
              Reset Cycle
            </label>
          </div>
        )}

        <form onSubmit={handleRedeem} className="space-y-3">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder={`${prefix}-XXXXXXXXXX`}
            className="w-full px-3.5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 uppercase outline-none focus:border-blue-500"
          />
          {msg && (
            <p className={`text-[11px] font-bold ${msg.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
              {msg.text}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{busy ? 'Verifying...' : 'Verify & Apply'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
