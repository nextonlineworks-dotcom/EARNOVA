import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Clock, CheckCircle2, AlertCircle, ArrowUpCircle, History, ReceiptText, ShieldCheck, ChevronDown, Headset } from 'lucide-react';
import { db, auth, getUserDocId } from '../lib/firebase';
import { collection, query, where, getDocs, limit, doc, updateDoc, setDoc, getDoc, increment } from 'firebase/firestore';
import { cn } from '../lib/utils';
import {
  appendAuditLog,
  getUsedCodes,
  markCodeUsed,
  markLedgerCodeUsed,
  verifySignedAmountCode,
  verifySignedRejectCode,
  isRejectCodeInput,
} from '../utils/verificationEngine';
import { pullUsedCodesFromServer, syncAuditLog, syncUsedCode } from '../utils/offlineSync';

interface RechargeHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  t: any;
  onContactSupport?: () => void;
}

export function RechargeHistoryModal({ isOpen, onClose, onContactSupport }: RechargeHistoryModalProps) {
  const [recharges, setRecharges] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [userPhone, setUserPhone] = useState('');
  const [expandedPendingId, setExpandedPendingId] = useState<string | null>(null);
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [codeFeedback, setCodeFeedback] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const loadRecharges = async () => {
    const uid = getUserDocId();
    if (!uid || uid === 'guest') {
      setLoading(false);
      return;
    }
    setLoading(true);
    let localBackup: any[] = [];
    try {
      const stored = localStorage.getItem(`earnova_cache_recharges_${uid}`);
      if (stored) localBackup = JSON.parse(stored);
    } catch {}

    // Best-effort sync of used codes from server
    pullUsedCodesFromServer().catch(() => {});

    try {
      const userSnap = await getDoc(doc(db, 'users', uid));
      if (userSnap.exists()) {
        setUserPhone(userSnap.data().phoneNumber || userSnap.data().phone || uid);
      } else {
        setUserPhone(auth.currentUser?.phoneNumber || uid);
      }
    } catch {
      setUserPhone(auth.currentUser?.phoneNumber || uid);
    }

    try {
      const q = query(collection(db, 'recharges'), where('userId', '==', uid), limit(1000));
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
      setRecharges(data);
      try {
        localStorage.setItem(`earnova_cache_recharges_${uid}`, JSON.stringify(data));
      } catch {}
    } catch {
      if (localBackup.length > 0) setRecharges(localBackup);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadRecharges();
    }
  }, [isOpen]);

  const handleTogglePending = (id: string) => {
    setExpandedPendingId((prev) => {
      const next = prev === id ? null : id;
      if (next) {
        setTimeout(() => {
          inputRefs.current[id]?.focus();
        }, 120);
      }
      return next;
    });
  };

  const handleVerifyOfflineCode = async (item: any, e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const uid = getUserDocId();
    const rawCode = (codeInputs[item.id] || '').trim();
    if (!rawCode) {
      setCodeFeedback((prev) => ({ ...prev, [item.id]: { ok: false, msg: 'Enter your XXXXX-XXXXX verification code.' } }));
      return;
    }
    const phoneToVerify = userPhone || auth.currentUser?.phoneNumber || item.userId || uid;
    const refToVerify = item.transactionId || item.reference || item.ftCode || `DEP${String(item.id || '').slice(-6).toUpperCase()}`;
    const amount = Number(item.amount) || 0;

    setVerifyingId(item.id);
    if (isRejectCodeInput(rawCode)) {
      const rej = verifySignedRejectCode({
        code: rawCode,
        phone: phoneToVerify,
        amount,
        ref: refToVerify,
        kind: 'recharge',
        usedCodes: getUsedCodes(),
      });
      if (!rej.valid || !rej.matchedCode) {
        setCodeFeedback((prev) => ({ ...prev, [item.id]: { ok: false, msg: rej.reason || 'Invalid reject code.' } }));
        setVerifyingId(null);
        return;
      }
      try {
        const latestSnap = await getDoc(doc(db, 'recharges', item.id));
        const curStatus = latestSnap.exists() ? String(latestSnap.data()?.status || '').toLowerCase() : '';
        if (curStatus === 'approved' || curStatus === 'rejected') {
          setCodeFeedback((prev) => ({ ...prev, [item.id]: { ok: false, msg: `This deposit is already ${curStatus}.` } }));
          return;
        }
        markCodeUsed(rej.matchedCode);
        markLedgerCodeUsed(rej.matchedCode, phoneToVerify);
        await updateDoc(doc(db, 'recharges', item.id), {
          status: 'rejected',
          rejectedCode: rej.formattedCode || rej.matchedCode,
          rejectedAt: Date.now(),
        });
        syncUsedCode(rej.matchedCode, phoneToVerify).catch(() => {});
        const audit = appendAuditLog({
          userId: uid,
          phone: phoneToVerify,
          actionType: 'DEPOSIT_REJECTED_BY_CODE',
          description: `Deposit ${item.id} rejected with code ${rej.formattedCode || rej.matchedCode} (ETB ${amount}).`,
          actor: 'user',
        });
        syncAuditLog(audit).catch(() => {});
        setRecharges((prev) => {
          const updatedList = prev.map((r) =>
            r.id === item.id ? { ...r, status: 'rejected', rejectedCode: rej.formattedCode } : r
          );
          try {
            localStorage.setItem(`earnova_cache_recharges_${uid}`, JSON.stringify(updatedList));
          } catch {}
          return updatedList;
        });
        setCodeFeedback((prev) => ({ ...prev, [item.id]: { ok: false, msg: 'Deposit rejected by verification code.' } }));
        setCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
      } catch {
        setCodeFeedback((prev) => ({ ...prev, [item.id]: { ok: false, msg: 'Could not update deposit record.' } }));
      } finally {
        setVerifyingId(null);
      }
      return;
    }

    const res = verifySignedAmountCode({
      code: rawCode,
      phone: phoneToVerify,
      amount,
      ref: refToVerify,
      usedCodes: getUsedCodes(),
    });

    if (!res.valid || !res.matchedCode) {
      setCodeFeedback((prev) => ({ ...prev, [item.id]: { ok: false, msg: res.reason || 'Invalid verification code.' } }));
      setVerifyingId(null);
      return;
    }

    try {
      // Atomic single-use redemption + wallet credit
      markCodeUsed(res.matchedCode);
      markLedgerCodeUsed(res.matchedCode, phoneToVerify);

      await updateDoc(doc(db, 'recharges', item.id), {
        status: 'approved',
        verifiedCode: res.formattedCode || res.matchedCode,
        verifiedOfflineAt: Date.now(),
      });

      await setDoc(
        doc(db, 'users', uid),
        {
          personal: increment(amount),
          totalRecharged: increment(amount),
        },
        { merge: true }
      );

      syncUsedCode(res.matchedCode, phoneToVerify).catch(() => {});
      const audit = appendAuditLog({
        userId: uid,
        phone: phoneToVerify,
        actionType: 'DEPOSIT_VERIFIED_OFFLINE',
        description: `Verified deposit ${item.id} offline with code ${res.formattedCode || res.matchedCode} (+ETB ${amount}).`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});

      setRecharges((prev) => {
        const updatedList = prev.map((r) =>
          r.id === item.id ? { ...r, status: 'approved', verifiedCode: res.formattedCode } : r
        );
        try {
          localStorage.setItem(`earnova_cache_recharges_${uid}`, JSON.stringify(updatedList));
        } catch {}
        return updatedList;
      });

      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: true, msg: `Verified! ETB ${amount.toLocaleString()} added to your wallet.` },
      }));
      setCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
    } catch {
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Could not save verification. Please retry.' },
      }));
    } finally {
      setVerifyingId(null);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'approved':
        return <CheckCircle2 size={16} className="text-emerald-500" />;
      case 'rejected':
        return <AlertCircle size={16} className="text-rose-500" />;
      default:
        return <Clock size={16} className="text-amber-500" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved':
        return 'bg-emerald-50 text-emerald-700 border-emerald-100';
      case 'rejected':
        return 'bg-rose-50 text-rose-700 border-rose-100';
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
                  <div className="w-10 h-10 bg-indigo-100 rounded-2xl flex items-center justify-center text-indigo-600">
                    <History size={20} />
                  </div>
                  <h2 className="text-2xl font-black italic text-gray-900 tracking-tighter uppercase leading-none">
                    Recharge History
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
                  <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Loading history...</p>
                </div>
              ) : recharges.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-60 space-y-4 text-center px-8">
                  <div className="w-16 h-16 bg-gray-100 rounded-3xl flex items-center justify-center text-gray-300">
                    <ReceiptText size={32} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-black text-gray-400 uppercase tracking-widest">No Recharges Yet</h3>
                    <p className="text-[10px] font-medium text-gray-400 leading-relaxed">
                      Your recharge requests waiting for approval will appear here.
                    </p>
                  </div>
                </div>
              ) : (
                recharges.map((item) => {
                  const status = (item.status || 'pending').toLowerCase();
                  const isPending = status === 'pending';
                  const isExpanded = isPending && expandedPendingId === item.id;
                  const fb = codeFeedback[item.id];
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        'bg-white p-4 rounded-2xl border shadow-sm space-y-3 transition-colors',
                        isPending ? 'border-amber-200 hover:border-indigo-300' : 'border-gray-100'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => isPending && handleTogglePending(item.id)}
                        className={cn(
                          'w-full text-left space-y-3',
                          isPending ? 'cursor-pointer active:opacity-80' : 'cursor-default'
                        )}
                        aria-expanded={isPending ? isExpanded : undefined}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                              <ArrowUpCircle size={16} />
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
                              {status}
                            </div>
                            {isPending && (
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
                            <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Ref ID</p>
                            <p className="text-[10px] font-bold font-mono text-gray-700 truncate max-w-[120px] ml-auto">
                              {item.transactionId || 'N/A'}
                            </p>
                          </div>
                        </div>

                        {isPending && !isExpanded && (
                          <div className="pt-1 flex items-center justify-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-indigo-600">
                            <ShieldCheck size={13} />
                            <span>Tap to Verify by Code</span>
                          </div>
                        )}
                      </button>

                      {isExpanded && (
                        <form
                          onSubmit={(e) => handleVerifyOfflineCode(item, e)}
                          className="pt-2.5 border-t border-dashed border-gray-200 space-y-2.5"
                        >
                          <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-indigo-700">
                            <ShieldCheck size={13} />
                            <span>Verify by Code</span>
                          </div>
                          <div className="flex gap-2">
                            <input
                              ref={(el) => {
                                inputRefs.current[item.id] = el;
                              }}
                              type="text"
                              value={codeInputs[item.id] || ''}
                              onChange={(e) =>
                                setCodeInputs((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value.toUpperCase(),
                                }))
                              }
                              placeholder="XXXXX-XXXXX"
                              autoCapitalize="characters"
                              className="flex-1 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono font-bold text-gray-900 uppercase outline-none focus:border-indigo-500"
                            />
                            <button
                              type="submit"
                              disabled={verifyingId === item.id}
                              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-[10px] font-black uppercase tracking-wider cursor-pointer active:scale-95 transition-transform"
                            >
                              {verifyingId === item.id ? '...' : 'Verify'}
                            </button>
                          </div>
                          {onContactSupport && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onContactSupport();
                              }}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 underline cursor-pointer"
                            >
                              <Headset size={12} /> Need your code? Contact Customer Support
                            </button>
                          )}
                          {fb && (
                            <p className={cn('text-[10px] font-bold', fb.ok ? 'text-emerald-600' : 'text-rose-600')}>
                              {fb.msg}
                            </p>
                          )}
                        </form>
                      )}

                      {!isPending && fb && (
                        <p className={cn('text-[10px] font-bold pt-1 border-t border-gray-50', fb.ok ? 'text-emerald-600' : 'text-rose-600')}>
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
              <p className="text-[10px] font-black text-gray-400 uppercase text-center tracking-widest leading-none">
                Tap any pending recharge to verify by code.
              </p>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
