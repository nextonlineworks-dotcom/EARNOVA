import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Clock, CheckCircle2, AlertCircle, ArrowDownLeft, Wallet, ShieldCheck, Headset, ChevronDown } from 'lucide-react';
import { db, auth, getUserDocId } from '../lib/firebase';
import { collection, query, where, getDocs, limit, doc, getDoc, updateDoc, setDoc, increment } from 'firebase/firestore';
import { cn } from '../lib/utils';
import {
  appendAuditLog,
  getUsedCodes,
  markCodeUsed,
  markLedgerCodeUsed,
  markUnlockCodeUsed,
  verifySignedAmountCode,
  verifySignedRejectCode,
  verifyUnlockCode,
  isRejectCodeInput,
} from '../utils/verificationEngine';
import { pullUsedCodesFromServer, redeemUnlockCodeRemote, syncAuditLog, syncUsedCode } from '../utils/offlineSync';

interface WithdrawalHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  t: any;
  onContactSupport?: () => void;
}

export function WithdrawalHistoryModal({ isOpen, onClose, onContactSupport }: WithdrawalHistoryModalProps) {
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [userPhone, setUserPhone] = useState('');
  const [expandedPendingId, setExpandedPendingId] = useState<string | null>(null);
  const [taxFtInputs, setTaxFtInputs] = useState<Record<string, string>>({});
  const [releaseCodeInputs, setReleaseCodeInputs] = useState<Record<string, string>>({});
  const [feedbackMap, setFeedbackMap] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const releaseInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const loadWithdrawals = async () => {
    const uid = getUserDocId();
    if (!uid || uid === 'guest') {
      setLoading(false);
      return;
    }
    setLoading(true);
    let localBackup: any[] = [];
    try {
      const stored = localStorage.getItem(`earnova_cache_withdrawals_${uid}`);
      if (stored) localBackup = JSON.parse(stored);
    } catch {}

    pullUsedCodesFromServer().catch(() => {});

    try {
      const uSnap = await getDoc(doc(db, 'users', uid));
      if (uSnap.exists()) setUserPhone(uSnap.data().phoneNumber || uSnap.data().phone || uid);
      else setUserPhone(auth.currentUser?.phoneNumber || uid);
    } catch {
      setUserPhone(auth.currentUser?.phoneNumber || uid);
    }

    try {
      const q = query(collection(db, 'withdrawals'), where('userId', '==', uid), limit(1000));
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as any));
      data.sort((a: any, b: any) => {
        const getMs = (val: any) => {
          if (!val) return 0;
          if (val.seconds !== undefined) return val.seconds * 1000 + (val.nanoseconds || 0) / 1000000;
          if (typeof val.toDate === 'function') return val.toDate().getTime();
          return new Date(val).getTime();
        };
        return getMs(b.timestamp) - getMs(a.timestamp);
      });
      setWithdrawals(data);
      try {
        localStorage.setItem(`earnova_cache_withdrawals_${uid}`, JSON.stringify(data));
      } catch {}
    } catch {
      if (localBackup.length > 0) setWithdrawals(localBackup);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadWithdrawals();
    }
  }, [isOpen]);

  const handleTogglePending = (id: string) => {
    setExpandedPendingId((prev) => {
      const next = prev === id ? null : id;
      if (next) {
        setTimeout(() => {
          releaseInputRefs.current[id]?.focus();
        }, 120);
      }
      return next;
    });
  };

  const handleSubmitTaxFt = async (item: any) => {
    const uid = getUserDocId();
    const ftCode = (taxFtInputs[item.id] || '').trim().toUpperCase();
    if (!ftCode) {
      setFeedbackMap((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Please enter your tax payment FT reference code.' },
      }));
      return;
    }
    setBusyId(item.id);
    try {
      await updateDoc(doc(db, 'withdrawals', item.id), {
        status: 'tax_submitted',
        taxFtCode: ftCode,
        taxReference: ftCode,
        taxSubmittedAt: Date.now(),
      });
      setWithdrawals((prev) => {
        const updated = prev.map((w) =>
          w.id === item.id ? { ...w, status: 'tax_submitted', taxFtCode: ftCode, taxReference: ftCode } : w
        );
        try {
          localStorage.setItem(`earnova_cache_withdrawals_${uid}`, JSON.stringify(updated));
        } catch {}
        return updated;
      });
      const audit = appendAuditLog({
        userId: uid,
        phone: userPhone || uid,
        actionType: 'WITHDRAWAL_TAX_SUBMITTED',
        description: `Submitted 10% tax FT reference ${ftCode} for withdrawal ${item.id} (ETB ${item.amount}).`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});
      setFeedbackMap((prev) => ({
        ...prev,
        [item.id]: { ok: true, msg: 'Tax payment reference submitted. Contact Customer Support for your release code.' },
      }));
      setTaxFtInputs((prev) => ({ ...prev, [item.id]: '' }));
    } catch {
      setFeedbackMap((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Could not submit tax reference. Please try again.' },
      }));
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyReleaseCode = async (item: any, e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const uid = getUserDocId();
    const rawCode = (releaseCodeInputs[item.id] || '').trim().toUpperCase();
    if (!rawCode) {
      setFeedbackMap((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Enter your release code (XXXXX-XXXXX) or TL- unlock code.' },
      }));
      return;
    }
    const phoneToVerify = userPhone || auth.currentUser?.phoneNumber || item.userId || uid;
    const isTlCode = rawCode.startsWith('TL');

    setBusyId(item.id);
    if (isTlCode) {
      const res = verifyUnlockCode({
        code: rawCode,
        phone: phoneToVerify,
        prefix: 'TL',
        extraParam: 'TL',
        usedCodes: getUsedCodes(),
      });
      if (!res.valid || !res.matchedCode) {
        setFeedbackMap((prev) => ({ ...prev, [item.id]: { ok: false, msg: res.reason || 'Invalid TL unlock code.' } }));
        setBusyId(null);
        return;
      }
      markCodeUsed(res.matchedCode);
      markUnlockCodeUsed(res.matchedCode);
      try {
        await updateDoc(doc(db, 'withdrawals', item.id), {
          taxTimeLockCleared: true,
          taxUnlockCode: res.formattedCode || res.matchedCode,
        });
      } catch {}
      redeemUnlockCodeRemote(res.matchedCode, false).catch(() => {});
      const audit = appendAuditLog({
        userId: uid,
        phone: phoneToVerify,
        actionType: 'TAX_TIMELOCK_UNLOCKED',
        description: `Unlocked tax time-lock on withdrawal ${item.id} with ${res.formattedCode || res.matchedCode}.`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});
      setFeedbackMap((prev) => ({ ...prev, [item.id]: { ok: true, msg: 'Tax time-lock cleared successfully!' } }));
      setReleaseCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
      setBusyId(null);
      return;
    }

    const refToVerify = item.orderRef || item.taxFtCode || item.taxReference || item.transactionId || `TAX${String(item.id || '').slice(-6).toUpperCase()}`;

    if (isRejectCodeInput(rawCode)) {
      const rej = verifySignedRejectCode({
        code: rawCode,
        phone: phoneToVerify,
        amount: Number(item.amount) || 0,
        ref: refToVerify,
        kind: 'withdrawal',
        usedCodes: getUsedCodes(),
      });
      if (!rej.valid || !rej.matchedCode) {
        setFeedbackMap((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: rej.reason || 'Invalid reject code.' },
        }));
        setBusyId(null);
        return;
      }
      try {
        const wRef = doc(db, 'withdrawals', item.id);
        const wSnap = await getDoc(wRef);
        const wData = wSnap.exists() ? wSnap.data() : item;
        const curStatus = String(wData?.status || '').toLowerCase();
        if (curStatus === 'rejected' || curStatus === 'approved' || curStatus === 'successful') {
          setFeedbackMap((prev) => ({
            ...prev,
            [item.id]: { ok: false, msg: `This withdrawal is already ${curStatus}.` },
          }));
          return;
        }
        const refundAmt = Number(wData?.amount ?? item.amount) || 0;
        const walletUpper = String(wData?.wallet || item.wallet || 'INCOME').toUpperCase();
        const walletField = walletUpper === 'PERSONAL' ? 'personal' : 'income';
        markCodeUsed(rej.matchedCode);
        markLedgerCodeUsed(rej.matchedCode, phoneToVerify);
        await updateDoc(wRef, {
          status: 'rejected',
          rejectedCode: rej.formattedCode || rej.matchedCode,
          rejectedAt: Date.now(),
        });
        if (uid && refundAmt > 0) {
          await setDoc(doc(db, 'users', uid), { [walletField]: increment(refundAmt) }, { merge: true });
        }
        syncUsedCode(rej.matchedCode, phoneToVerify).catch(() => {});
        const audit = appendAuditLog({
          userId: uid,
          phone: phoneToVerify,
          actionType: 'WITHDRAWAL_REJECTED_BY_CODE',
          description: `Withdrawal ${item.id} rejected with code ${rej.formattedCode || rej.matchedCode} and refunded ETB ${refundAmt} to ${walletUpper} wallet.`,
          actor: 'user',
        });
        syncAuditLog(audit).catch(() => {});
        setWithdrawals((prev) => {
          const updated = prev.map((w) =>
            w.id === item.id ? { ...w, status: 'rejected', rejectedCode: rej.formattedCode } : w
          );
          try {
            localStorage.setItem(`earnova_cache_withdrawals_${uid}`, JSON.stringify(updated));
          } catch {}
          return updated;
        });
        setFeedbackMap((prev) => ({
          ...prev,
          [item.id]: {
            ok: false,
            msg: `Withdrawal rejected. ETB ${refundAmt.toLocaleString()} refunded to your ${walletUpper} wallet.`,
          },
        }));
        setReleaseCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
      } catch {
        setFeedbackMap((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: 'Could not update withdrawal status.' },
        }));
      } finally {
        setBusyId(null);
      }
      return;
    }

    const res = verifySignedAmountCode({
      code: rawCode,
      phone: phoneToVerify,
      amount: Number(item.amount) || 0,
      ref: refToVerify,
      usedCodes: getUsedCodes(),
    });
    if (!res.valid || !res.matchedCode) {
      setFeedbackMap((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: res.reason || 'Invalid release code.' },
      }));
      setBusyId(null);
      return;
    }

    try {
      markCodeUsed(res.matchedCode);
      markLedgerCodeUsed(res.matchedCode, phoneToVerify);
      await updateDoc(doc(db, 'withdrawals', item.id), {
        status: 'successful',
        releaseCode: res.formattedCode || res.matchedCode,
        releasedOfflineAt: Date.now(),
      });
      syncUsedCode(res.matchedCode, phoneToVerify).catch(() => {});
      const audit = appendAuditLog({
        userId: uid,
        phone: phoneToVerify,
        actionType: 'WITHDRAWAL_RELEASED_OFFLINE',
        description: `Verified withdrawal release code ${res.formattedCode || res.matchedCode} for ETB ${item.amount}.`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});
      setWithdrawals((prev) => {
        const updated = prev.map((w) =>
          w.id === item.id ? { ...w, status: 'successful', releaseCode: res.formattedCode } : w
        );
        try {
          localStorage.setItem(`earnova_cache_withdrawals_${uid}`, JSON.stringify(updated));
        } catch {}
        return updated;
      });
      setFeedbackMap((prev) => ({
        ...prev,
        [item.id]: { ok: true, msg: 'Tax release code verified! Payout marked complete.' },
      }));
      setReleaseCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
    } catch {
      setFeedbackMap((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Could not update withdrawal status.' },
      }));
    } finally {
      setBusyId(null);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
      case 'successful':
      case 'approved':
        return <CheckCircle2 size={16} className="text-emerald-500" />;
      case 'failed':
      case 'rejected':
        return <AlertCircle size={16} className="text-rose-500" />;
      default:
        return <Clock size={16} className="text-amber-500" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
      case 'successful':
      case 'approved':
        return 'bg-emerald-50 text-emerald-700 border-emerald-100';
      case 'failed':
      case 'rejected':
        return 'bg-rose-50 text-rose-700 border-rose-100';
      case 'tax_submitted':
        return 'bg-blue-50 text-blue-700 border-blue-100';
      default:
        return 'bg-amber-50 text-amber-700 border-amber-100';
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className="relative bg-gray-50 w-full max-w-md rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col h-[85vh]"
          >
            <div className="p-6 pt-8 bg-white border-b border-gray-100 flex-shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-100 rounded-2xl flex items-center justify-center text-blue-600">
                    <Clock size={20} />
                  </div>
                  <h2 className="text-2xl font-black italic text-gray-900 tracking-tighter uppercase leading-none">
                    Withdrawal History
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 bg-gray-100 rounded-full text-gray-500 active:scale-90 transition-transform cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {loading ? (
                <div className="flex flex-col items-center justify-center h-40 space-y-2">
                  <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Loading history...</p>
                </div>
              ) : withdrawals.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-60 space-y-4 text-center px-8">
                  <div className="w-16 h-16 bg-gray-100 rounded-3xl flex items-center justify-center text-gray-300">
                    <ArrowDownLeft size={32} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-black text-gray-400 uppercase tracking-widest">No Withdrawals Yet</h3>
                    <p className="text-[10px] font-medium text-gray-400 leading-relaxed">
                      Your withdrawal transactions will appear here once you initiate them.
                    </p>
                  </div>
                </div>
              ) : (
                withdrawals.map((item) => {
                  const status = (item.status || 'pending').toLowerCase();
                  const taxAmount = Math.round((Number(item.amount) || 0) * 0.1);
                  const fb = feedbackMap[item.id];
                  const isPendingTax = status === 'pending' || status === 'tax_submitted';
                  const isExpanded = isPendingTax && expandedPendingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        'bg-white p-4 rounded-2xl border shadow-sm space-y-3 transition-colors',
                        isPendingTax ? 'border-amber-200 hover:border-emerald-300' : 'border-gray-100'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => isPendingTax && handleTogglePending(item.id)}
                        className={cn(
                          'w-full text-left space-y-3',
                          isPendingTax ? 'cursor-pointer active:opacity-80' : 'cursor-default'
                        )}
                        aria-expanded={isPendingTax ? isExpanded : undefined}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                              <Wallet size={16} />
                            </div>
                            <div>
                              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest leading-none mb-1">
                                Amount
                              </p>
                              <p className="text-sm font-black text-gray-900 uppercase italic">
                                ETB {Number(item.amount || 0).toLocaleString()}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <div
                              className={cn(
                                'px-3 py-1.5 rounded-full border text-[9px] font-black uppercase flex items-center gap-1.5',
                                getStatusColor(status)
                              )}
                            >
                              {getStatusIcon(status)}
                              {status.replace('_', ' ')}
                            </div>
                            {isPendingTax && (
                              <ChevronDown
                                size={16}
                                className={cn(
                                  'text-amber-600 transition-transform',
                                  isExpanded && 'rotate-180'
                                )}
                              />
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4 pt-2 border-t border-gray-50">
                          <div>
                            <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Date</p>
                            <p className="text-[10px] font-bold text-gray-700">
                              {item.timestamp?.toDate
                                ? item.timestamp.toDate().toLocaleString()
                                : item.timestamp
                                ? new Date(item.timestamp).toLocaleString()
                                : 'Processing...'}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Method</p>
                            <p className="text-[10px] font-bold text-gray-700">{item.bankName || item.method || 'Unknown'}</p>
                          </div>
                        </div>

                        {isPendingTax && !isExpanded && (
                          <div className="pt-1 flex items-center justify-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-700">
                            <ShieldCheck size={13} />
                            <span>Tap to Verify by Code</span>
                          </div>
                        )}
                      </button>

                      {isExpanded && (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-black text-amber-800 uppercase tracking-wider">10% Tax Release</span>
                            <span className="font-black text-amber-900">ETB {taxAmount.toLocaleString()}</span>
                          </div>
                          <div className="p-2.5 bg-white/80 rounded-lg border border-amber-100 flex items-start gap-2 text-[10px] text-amber-900 leading-relaxed">
                            <Headset size={14} className="text-amber-600 shrink-0 mt-0.5" />
                            <div>
                              <strong>Receive the account from Customer Support.</strong> Do not send funds to any unverified account.
                              {onContactSupport && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onContactSupport();
                                  }}
                                  className="block mt-1 text-blue-600 font-black underline cursor-pointer"
                                >
                                  Open Customer Support
                                </button>
                              )}
                            </div>
                          </div>

                          {status === 'pending' ? (
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={taxFtInputs[item.id] || ''}
                                onChange={(e) =>
                                  setTaxFtInputs((prev) => ({ ...prev, [item.id]: e.target.value.toUpperCase() }))
                                }
                                placeholder="Tax Payment FT Code"
                                className="flex-1 px-2.5 py-2 bg-white border border-amber-200 rounded-lg text-[11px] font-mono font-bold text-gray-900 outline-none focus:border-amber-500"
                              />
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => handleSubmitTaxFt(item)}
                                className="px-3 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-black uppercase cursor-pointer"
                              >
                                Submit FT
                              </button>
                            </div>
                          ) : (
                            <div className="text-[10px] font-bold text-blue-700">
                              Submitted FT: <span className="font-mono">{item.taxFtCode || item.taxReference}</span>
                            </div>
                          )}

                          <form
                            onSubmit={(e) => handleVerifyReleaseCode(item, e)}
                            className="pt-2 border-t border-amber-200/70 space-y-1.5"
                          >
                            <div className="flex items-center gap-1 text-[10px] font-black text-gray-700 uppercase">
                              <ShieldCheck size={12} className="text-emerald-600" />
                              <span>Verify by Code (Release or TL- Unlock)</span>
                            </div>
                            <div className="flex gap-2">
                              <input
                                ref={(el) => {
                                  releaseInputRefs.current[item.id] = el;
                                }}
                                type="text"
                                value={releaseCodeInputs[item.id] || ''}
                                onChange={(e) =>
                                  setReleaseCodeInputs((prev) => ({ ...prev, [item.id]: e.target.value.toUpperCase() }))
                                }
                                placeholder="XXXXX-XXXXX or TL-..."
                                autoCapitalize="characters"
                                className="flex-1 px-2.5 py-2 bg-white border border-gray-200 rounded-lg text-[11px] font-mono font-bold text-gray-900 outline-none focus:border-emerald-500"
                              />
                              <button
                                type="submit"
                                disabled={busyId === item.id}
                                className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-black uppercase cursor-pointer active:scale-95 transition-transform"
                              >
                                {busyId === item.id ? '...' : 'Verify'}
                              </button>
                            </div>
                          </form>

                          {fb && (
                            <p className={cn('text-[10px] font-bold', fb.ok ? 'text-emerald-700' : 'text-rose-600')}>
                              {fb.msg}
                            </p>
                          )}
                        </div>
                      )}

                      {!isPendingTax && fb && (
                        <p className={cn('text-[10px] font-bold pt-1 border-t border-gray-50', fb.ok ? 'text-emerald-700' : 'text-rose-600')}>
                          {fb.msg}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-4 bg-white border-t border-gray-100 flex-shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="w-full bg-rose-50 text-rose-600 py-4 rounded-2xl font-black text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all border border-rose-100 mb-2 cursor-pointer"
              >
                Exit View
              </button>
              <p className="text-[10px] font-black text-gray-400 uppercase text-center tracking-widest">
                Tap any pending withdrawal to verify by code.
              </p>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
