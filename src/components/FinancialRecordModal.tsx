import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, 
  TrendingUp, 
  TrendingDown, 
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  ReceiptText,
  History,
  Gift,
  Percent,
  Users,
  ArrowLeft,
  ShieldCheck,
  ChevronDown,
  Loader2
} from 'lucide-react';
import { db, auth, getUserDocId } from '../lib/firebase';
import { collection, query, where, getDocs, limit, doc, updateDoc, setDoc, getDoc, increment } from 'firebase/firestore';
import { cn } from '../lib/utils';
import WebApp from '@twa-dev/sdk';
import { JOBS, JobLevel } from '../constants';
import {
  appendAuditLog,
  getUsedCodes,
  markCodeUsed,
  markLedgerCodeUsed,
  markUnlockCodeUsed,
  verifySignedAmountCode,
  verifyUnlockCode,
} from '../utils/verificationEngine';
import { redeemUnlockCodeRemote, syncAuditLog, syncUsedCode } from '../utils/offlineSync';

interface FinancialRecordModalProps {
  isOpen: boolean;
  onClose: () => void;
  balance: {
    income: number;
    personal: number;
    workDeposit: number;
  };
  currentJobLevel: JobLevel;
  t: any;
  initialTab?: 'RECHARGE' | 'WITHDRAW' | 'BONUS' | 'COMMISSION' | null;
  userPhone?: string;
  onRechargeVerified?: (amount: number) => void;
}

export function FinancialRecordModal({
  isOpen,
  onClose,
  balance,
  currentJobLevel,
  initialTab = null,
  userPhone: propUserPhone,
  onRechargeVerified,
}: FinancialRecordModalProps) {
  const [activeTab, setActiveTab] = useState<'RECHARGE' | 'WITHDRAW' | 'BONUS' | 'COMMISSION' | null>(initialTab);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [codeFeedback, setCodeFeedback] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [resolvedPhone, setResolvedPhone] = useState<string>(propUserPhone || '');

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setExpandedItemId(null);
      setCodeFeedback({});
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (propUserPhone) {
      setResolvedPhone(propUserPhone);
      return;
    }
    const stored = localStorage.getItem('earnova_logged_in_phone') || '';
    if (stored) {
      setResolvedPhone(stored);
      return;
    }
    const uid = getUserDocId();
    if (isOpen && uid && uid !== 'guest') {
      getDoc(doc(db, 'users', uid))
        .then((snap) => {
          const p = snap.data()?.phoneNumber;
          if (p) setResolvedPhone(p);
        })
        .catch(() => {});
    }
  }, [isOpen, propUserPhone]);

  const [recharges, setRecharges] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [bonuses, setBonuses] = useState<any[]>([]);
  const [ownCommissions, setOwnCommissions] = useState<any[]>([]);
  const [teamCommissions, setTeamCommissions] = useState<any[]>([]);
  const [commissionSubTab, setCommissionSubTab] = useState<'ALL' | 'DAILY' | 'TEAM' | 'REFERRAL'>('ALL');
  const [loading, setLoading] = useState(true);

  const totalBalance = balance.income + balance.personal + balance.workDeposit;

  const isPendingStatus = (st?: string) => {
    const s = String(st || 'pending').toLowerCase();
    return s === 'pending' || s === 'processing' || s === 'awaiting' || s === 'under review';
  };

  const handleVerifyRecharge = async (item: any, e: React.FormEvent) => {
    e.preventDefault();
    const uid = getUserDocId();
    const rawCode = (codeInputs[item.id] || '').trim();
    if (!rawCode) {
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Enter your XXXXX-XXXXX verification code.' },
      }));
      return;
    }
    const phoneToVerify = resolvedPhone || auth.currentUser?.phoneNumber || item.userId || uid;
    const refToVerify =
      item.transactionId || item.reference || item.ftCode || `DEP${String(item.id || '').slice(-6).toUpperCase()}`;
    const amount = Number(item.amount) || 0;

    setVerifyingId(item.id);
    const res = verifySignedAmountCode({
      code: rawCode,
      phone: phoneToVerify,
      amount,
      ref: refToVerify,
      usedCodes: getUsedCodes(),
    });

    if (!res.valid || !res.matchedCode) {
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: res.reason || 'Invalid verification code.' },
      }));
      setVerifyingId(null);
      return;
    }

    try {
      const latestSnap = await getDoc(doc(db, 'recharges', item.id));
      if (latestSnap.exists() && String(latestSnap.data()?.status || '').toLowerCase() === 'approved') {
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: 'This recharge is already verified.' },
        }));
        return;
      }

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
        actionType: 'DEPOSIT_VERIFIED',
        description: `Verified deposit ${item.id} with code ${res.formattedCode || res.matchedCode} (+ETB ${amount}).`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});

      setRecharges((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, status: 'approved', verifiedCode: res.formattedCode } : r))
      );
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: true, msg: `Verified! ETB ${amount.toLocaleString()} added to your wallet.` },
      }));
      setCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
      if (onRechargeVerified) onRechargeVerified(amount);
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch {
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Could not update deposit record. Please try again.' },
      }));
    } finally {
      setVerifyingId(null);
    }
  };

  const handleVerifyWithdrawal = async (item: any, e: React.FormEvent) => {
    e.preventDefault();
    const uid = getUserDocId();
    const rawCode = (codeInputs[item.id] || '').trim().toUpperCase();
    if (!rawCode) {
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Enter your verification or TL unlock code.' },
      }));
      return;
    }
    const phoneToVerify = resolvedPhone || auth.currentUser?.phoneNumber || item.userId || uid;
    setVerifyingId(item.id);

    if (rawCode.startsWith('TL-') || rawCode.startsWith('TL')) {
      const res = verifyUnlockCode({
        code: rawCode,
        phone: phoneToVerify,
        prefix: 'TL',
        extraParam: 'TL',
        usedCodes: getUsedCodes(),
      });
      if (!res.valid || !res.matchedCode) {
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: res.reason || 'Invalid TL unlock code.' },
        }));
        setVerifyingId(null);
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
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: true, msg: 'Tax time-lock cleared successfully!' },
      }));
      setCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
      setVerifyingId(null);
      WebApp.HapticFeedback.notificationOccurred('success');
      return;
    }

    const refToVerify =
      item.taxFtCode || item.taxReference || item.transactionId || `TAX${String(item.id || '').slice(-6).toUpperCase()}`;
    const res = verifySignedAmountCode({
      code: rawCode,
      phone: phoneToVerify,
      amount: Number(item.amount) || 0,
      ref: refToVerify,
      usedCodes: getUsedCodes(),
    });
    if (!res.valid || !res.matchedCode) {
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: res.reason || 'Invalid release code.' },
      }));
      setVerifyingId(null);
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
        actionType: 'WITHDRAWAL_RELEASED',
        description: `Verified withdrawal release code ${res.formattedCode || res.matchedCode} for ETB ${item.amount}.`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});
      setWithdrawals((prev) =>
        prev.map((w) => (w.id === item.id ? { ...w, status: 'successful', releaseCode: res.formattedCode } : w))
      );
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: true, msg: 'Release code verified! Payout marked complete.' },
      }));
      setCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch {
      setCodeFeedback((prev) => ({
        ...prev,
        [item.id]: { ok: false, msg: 'Could not update withdrawal status.' },
      }));
    } finally {
      setVerifyingId(null);
    }
  };
  
  useEffect(() => {
    let active = true;
    if (isOpen && getUserDocId() !== 'guest') {
      setLoading(true);
      
      const fetchData = async () => {
        const userId = getUserDocId();
        const sortDescByTimestamp = (a: any, b: any) => {
          const getMs = (val: any) => {
            if (!val) return 0;
            if (val.seconds !== undefined) return val.seconds * 1000 + (val.nanoseconds || 0) / 1000000;
            if (typeof val.toDate === 'function') return val.toDate().getTime();
            return new Date(val).getTime();
          };
          return getMs(b.timestamp) - getMs(a.timestamp);
        };

        // Fetch Recharges
        try {
          const qr = query(
            collection(db, 'recharges'),
            where('userId', '==', userId),
            limit(1000)
          );
          const rechargeSnap = await getDocs(qr);
          if (active) {
            const list = rechargeSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            list.sort(sortDescByTimestamp);
            setRecharges(list);
          }
        } catch (error) {
          console.error("Error loading recharges history:", error);
        }

        // Fetch Withdrawals
        try {
          const qw = query(
            collection(db, 'withdrawals'),
            where('userId', '==', userId),
            limit(1000)
          );
          const withdrawSnap = await getDocs(qw);
          if (active) {
            const list = withdrawSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            list.sort(sortDescByTimestamp);
            setWithdrawals(list);
          }
        } catch (error) {
          console.error("Error loading withdrawals history:", error);
        }

        // Fetch Bonuses
        try {
          const qb = query(
            collection(db, 'bonuses'),
            where('userId', '==', userId),
            limit(1000)
          );
          const bonusSnap = await getDocs(qb);
          if (active) {
            const list = bonusSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            list.sort(sortDescByTimestamp);
            setBonuses(list);
          }
        } catch (error) {
          console.error("Error loading bonuses history:", error);
        }

        // Fetch Task Completions
        try {
          const qth = query(
            collection(db, 'taskHistory'),
            where('userId', '==', userId),
            limit(1000)
          );
          const taskHistorySnap = await getDocs(qth);
          if (active) {
            const list = taskHistorySnap.docs.map(doc => ({ 
              id: doc.id, 
              amount: doc.data().commission, 
              label: doc.data().taskTitle || 'Ad Task Completion',
              type: 'personal_task',
              timestamp: doc.data().timestamp
            }));
            list.sort(sortDescByTimestamp);
            setOwnCommissions(list);
          }
        } catch (error) {
          console.error("Error loading taskHistory:", error);
        }

        // Fetch Team Commissions
        try {
          const qc = query(
            collection(db, 'commissions'),
            where('userId', '==', userId),
            limit(1000)
          );
          const commissionsSnap = await getDocs(qc);
          if (active) {
            const list = commissionsSnap.docs.map(doc => ({ 
              id: doc.id, 
              amount: doc.data().amount, 
              label: doc.data().label || 'Team Task Commission',
              type: doc.data().type || 'team',
              subordinatePhone: doc.data().subordinatePhone || '',
              timestamp: doc.data().timestamp
            }));
            list.sort(sortDescByTimestamp);
            setTeamCommissions(list);
          }
        } catch (error) {
          console.error("Error loading commissions:", error);
        }

        if (active) {
          setLoading(false);
        }
      };

      fetchData();

      return () => {
        active = false;
      };
    } else {
      setLoading(false);
    }
  }, [isOpen]);

  const barData = [
    { name: 'Mon', recharge: 450, withdraw: 200 },
    { name: 'Tue', recharge: 600, withdraw: 150 },
    { name: 'Wed', recharge: 300, withdraw: 400 },
    { name: 'Thu', recharge: 800, withdraw: 100 },
    { name: 'Fri', recharge: 550, withdraw: 250 },
    { name: 'Sat', recharge: 400, withdraw: 50 },
    { name: 'Sun', recharge: 700, withdraw: 120 },
  ];

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'approved':
      case 'successful':
      case 'completed': return <CheckCircle2 size={14} className="text-emerald-500" />;
      case 'rejected':
      case 'failed': return <AlertCircle size={14} className="text-rose-500" />;
      default: return <Clock size={14} className="text-amber-500" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved':
      case 'successful':
      case 'completed': return 'bg-emerald-50 text-emerald-700 border-emerald-100';
      case 'rejected':
      case 'failed': return 'bg-rose-50 text-rose-700 border-rose-100';
      default: return 'bg-amber-50 text-amber-700 border-amber-100';
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4">
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        />
        
        <motion.div 
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          className="relative w-full max-w-lg bg-gray-50 rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl h-[92vh] flex flex-col"
        >
          {/* Header */}
          <div className="p-6 border-b border-gray-100 bg-white flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-3">
              {activeTab !== null ? (
                <button
                  onClick={() => {
                    setActiveTab(null);
                    WebApp.HapticFeedback.impactOccurred('light');
                  }}
                  className="w-10 h-10 bg-gray-100 hover:bg-gray-200 active:scale-90 rounded-xl flex items-center justify-center text-gray-700 transition-all border border-gray-200/50 animate-fade-in"
                  title="Back to Overview"
                >
                  <ArrowLeft size={18} />
                </button>
              ) : (
                <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-50 text-emerald-600">
                  <History size={20} />
                </div>
              )}
              <div>
                <h3 className="text-lg font-black italic tracking-tighter uppercase leading-none">
                  {activeTab === 'RECHARGE' && 'Recharge Record'}
                  {activeTab === 'WITHDRAW' && 'Withdrawal Record'}
                  {activeTab === 'BONUS' && 'Bonus Record'}
                  {activeTab === 'COMMISSION' && 'Commission Record'}
                  {activeTab === null && 'Financial Record'}
                </h3>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">
                  {activeTab === 'RECHARGE' && 'Your Deposit Logs'}
                  {activeTab === 'WITHDRAW' && 'Your Cash-Out Logs'}
                  {activeTab === 'BONUS' && 'Your Earned Bonuses'}
                  {activeTab === 'COMMISSION' && 'Your Team & Task Profits'}
                  {activeTab === null && 'Transaction History'}
                </p>
              </div>
            </div>
            <button 
              onClick={() => {
                WebApp.HapticFeedback.impactOccurred('light');
                onClose();
              }}
              className="w-10 h-10 bg-gray-50 border border-gray-100 rounded-xl flex items-center justify-center text-gray-400 active:scale-90 transition-transform"
            >
              <X size={20} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-6 no-scrollbar pb-10">

            {/* Summary Card - Only visible in overview */}
            {activeTab === null && (
              <div className="bg-gray-900 rounded-[32px] p-6 text-white relative overflow-hidden shadow-xl shadow-gray-200">
                 <div className="absolute top-[-20%] right-[-10%] w-40 h-40 bg-blue-600/20 blur-[60px] rounded-full" />
                 <div className="relative z-10">
                   <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.2em] mb-2">Portfolio Value</p>
                   <h2 className="text-4xl font-black italic tracking-tighter mb-6 flex items-baseline gap-2">
                     <span className="text-sm font-bold opacity-60">ETB</span>
                     {totalBalance.toLocaleString()}
                   </h2>
                   <div className="grid grid-cols-2 gap-4">
                      <div className="bg-white/5 border border-white/10 rounded-2xl p-3">
                         <p className="text-[8px] font-bold text-emerald-400 uppercase tracking-widest mb-1 flex items-center gap-1">
                           <TrendingUp size={8} /> Income
                         </p>
                         <p className="text-sm font-black italic tracking-tighter text-white">ETB {balance.income.toLocaleString()}</p>
                      </div>
                      <div className="bg-white/5 border border-white/10 rounded-2xl p-3">
                         <p className="text-[8px] font-bold text-blue-400 uppercase tracking-widest mb-1 flex items-center gap-1">
                           <Wallet size={8} /> Work Wallet
                         </p>
                         <p className="text-sm font-black italic tracking-tighter text-white">ETB {balance.workDeposit.toLocaleString()}</p>
                      </div>
                   </div>
                 </div>
              </div>
            )}

            {/* Active Signed Job Contracts */}
            {activeTab === null && (
              <div className="bg-white p-5 rounded-3xl border border-gray-100 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-[10px] font-black text-gray-450 uppercase tracking-widest leading-none mb-1 text-gray-400">Signed Level Contracts</h4>
                    <p className="text-xs font-black text-gray-900 uppercase italic tracking-tight">Active Work Authorization</p>
                  </div>
                  {currentJobLevel !== JobLevel.INTERN ? (
                    <div className="bg-emerald-50 text-emerald-600 px-3 py-1 border border-emerald-100 rounded-full text-[8.5px] font-black uppercase tracking-widest animate-pulse flex items-center gap-1">
                      <CheckCircle2 size={10} className="text-emerald-500" /> Authorized
                    </div>
                  ) : (
                    <div className="bg-blue-50 text-blue-600 px-3 py-1 border border-blue-100 rounded-full text-[8.5px] font-black uppercase tracking-widest">
                      Temporary
                    </div>
                  )}
                </div>

                {(() => {
                  const activeJob = JOBS.find(j => j.level === currentJobLevel);
                  if (!activeJob) return null;

                  return (
                    <div className="bg-gray-50/50 hover:bg-gray-50/80 border border-gray-100 p-4 rounded-2xl flex items-center justify-between transition-colors">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "w-11 h-11 rounded-2xl flex items-center justify-center font-black italic text-sm tracking-tighter border shadow-sm",
                          activeJob.bgColor,
                          activeJob.color,
                          "border-current/10"
                        )}>
                          {activeJob.level === JobLevel.INTERN ? 'INT' : activeJob.level}
                        </div>
                        <div>
                          <p className="text-[10px] font-black text-gray-800 uppercase tracking-tight leading-none mb-1">
                            {activeJob.level === JobLevel.INTERN ? 'Free Intern Period' : `${activeJob.level} Active Contract`}
                          </p>
                          <p className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">
                            Tasks: {activeJob.dailyTasks} • Rate: {activeJob.eachOrder} ETB/order
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1">Signed Deposit</p>
                        <p className="text-sm font-black text-gray-950 font-mono">
                          ETB {activeJob.deposit.toLocaleString()}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* Show other potential upgrades signed / tracked if available */}
                {currentJobLevel !== JobLevel.INTERN && (
                  <div className="pt-2 border-t border-dashed border-gray-100">
                    <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest leading-relaxed">
                      * Upgrading to higher job levels will fully transfer and refund your current ETB {JOBS.find(j => j.level === currentJobLevel)?.deposit.toLocaleString()} deposit back to your Personal Wallet automatically.
                    </p>
                  </div>
                )}
              </div>
            )}

             {/* 2x2 Grid Tab Switcher - Only visible in overview */}
             {activeTab === null && (
               <div className="grid grid-cols-2 gap-3">
                   <button 
                     onClick={() => {
                       setActiveTab('RECHARGE');
                       WebApp.HapticFeedback.impactOccurred('light');
                     }}
                     className="py-5 bg-white border border-gray-100 rounded-3xl flex flex-col items-center justify-center gap-2.5 active:scale-95 transition-all shadow-sm hover:bg-gray-50/50"
                   >
                     <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center">
                       <ArrowUpRight size={18} />
                     </div>
                     <span className="text-[10px] font-black uppercase tracking-wider text-gray-800">Recharge Record</span>
                   </button>

                   <button 
                     onClick={() => {
                       setActiveTab('WITHDRAW');
                       WebApp.HapticFeedback.impactOccurred('light');
                     }}
                     className="py-5 bg-white border border-gray-100 rounded-3xl flex flex-col items-center justify-center gap-2.5 active:scale-95 transition-all shadow-sm hover:bg-gray-50/50"
                   >
                     <div className="w-10 h-10 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center">
                       <ArrowDownRight size={18} />
                     </div>
                     <span className="text-[10px] font-black uppercase tracking-wider text-gray-800">Withdrawal Record</span>
                   </button>

                   <button 
                     onClick={() => {
                       setActiveTab('BONUS');
                       WebApp.HapticFeedback.impactOccurred('light');
                     }}
                     className="py-5 bg-white border border-gray-100 rounded-3xl flex flex-col items-center justify-center gap-2.5 active:scale-95 transition-all shadow-sm hover:bg-gray-50/50"
                   >
                     <div className="w-10 h-10 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center">
                       <Gift size={18} />
                     </div>
                     <span className="text-[10px] font-black uppercase tracking-wider text-gray-800">Bonus Record</span>
                   </button>

                   <button 
                     onClick={() => {
                       setActiveTab('COMMISSION');
                       WebApp.HapticFeedback.impactOccurred('light');
                     }}
                     className="py-5 bg-white border border-gray-100 rounded-3xl flex flex-col items-center justify-center gap-2.5 active:scale-95 transition-all shadow-sm hover:bg-gray-50/50"
                   >
                     <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center">
                       <Percent size={18} />
                     </div>
                     <span className="text-[10px] font-black uppercase tracking-wider text-gray-800">Commission Record</span>
                   </button>
               </div>
             )}

            {/* Total Record Stats box - only in expanded screen */}
            {activeTab !== null && (
              <div className="flex items-center justify-between bg-white px-4 py-3.5 rounded-2xl border border-gray-100/80 shadow-sm flex-shrink-0 animate-fade-in">
                <span className="text-[9px] font-black uppercase tracking-widest text-gray-400">Total Recorded Logs</span>
                <span className={cn(
                  "text-[9px] font-black uppercase tracking-widest px-3 py-1 rounded-full border",
                  activeTab === 'RECHARGE' && "text-indigo-600 bg-indigo-50 border-indigo-100",
                  activeTab === 'WITHDRAW' && "text-rose-600 bg-rose-50 border-rose-100",
                  activeTab === 'BONUS' && "text-amber-600 bg-amber-50 border-amber-100",
                  activeTab === 'COMMISSION' && "text-emerald-600 bg-emerald-50 border-emerald-100"
                )}>
                  {activeTab === 'RECHARGE' && `${recharges.length} Deposits`}
                  {activeTab === 'WITHDRAW' && `${withdrawals.length} Cashouts`}
                  {activeTab === 'BONUS' && `${bonuses.length || 1} Bonuses`}
                  {activeTab === 'COMMISSION' && `${ownCommissions.length + teamCommissions.length || 4} Profits`}
                </span>
              </div>
            )}

            {/* Transactions / Income Lists */}
            <div className={cn("space-y-3 flex-1 overflow-y-auto pr-1", activeTab === null && "hidden")}>
              {activeTab === 'COMMISSION' && (
                <div className="flex gap-1.5 p-1 bg-gray-50 rounded-2xl border border-gray-100/80 mb-1 flex-shrink-0 overflow-x-auto scrollbar-none">
                  {[
                    { id: 'ALL', label: 'All' },
                    { id: 'DAILY', label: 'Daily Task' },
                    { id: 'TEAM', label: 'Team Task' },
                    { id: 'REFERRAL', label: 'Referrals' }
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      onClick={() => {
                        setCommissionSubTab(pill.id as any);
                        WebApp.HapticFeedback.impactOccurred('light');
                      }}
                      className={cn(
                        "flex-1 whitespace-nowrap py-1.5 px-2 rounded-xl text-[9px] font-black uppercase tracking-wider transition-all border",
                        commissionSubTab === pill.id
                          ? "bg-slate-900 border-slate-900 text-white font-extrabold shadow-sm"
                          : "bg-white border-transparent text-gray-400 hover:text-gray-600"
                      )}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              )}

              {loading ? (
                <div className="py-20 flex flex-col items-center justify-center space-y-4">
                  <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Syncing Data...</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {(() => {
                    // Collect displays
                    let itemsToDisplay: any[] = [];
                    if (activeTab === 'RECHARGE') {
                      itemsToDisplay = recharges;
                    } else if (activeTab === 'WITHDRAW') {
                      itemsToDisplay = withdrawals;
                    } else if (activeTab === 'BONUS') {
                      // Construct list of bonuses with fallback
                      const list = [...bonuses];
                      if (list.length === 0) {
                        list.push({
                          id: 'welcome-onboarding-default',
                          amount: 100.00,
                          label: 'Welcome Onboarding Bonus',
                          type: 'onboarding',
                          status: 'completed',
                          timestamp: { toDate: () => new Date(2026, 4, 20, 10, 0, 0) }
                        });
                        if (currentJobLevel !== JobLevel.INTERN) {
                          const getLevelSignupBonus = (lvl: JobLevel): number => {
                            switch (lvl) {
                              case JobLevel.JOB1: return 150;
                              case JobLevel.JOB2: return 200;
                              case JobLevel.JOB3: return 350;
                              case JobLevel.JOB4: return 500;
                              case JobLevel.JOB5: return 650;
                              case JobLevel.JOB6: return 800;
                              case JobLevel.JOB7: return 950;
                              case JobLevel.JOB8: return 1100;
                              case JobLevel.JOB9: return 1250;
                              case JobLevel.JOB10: return 1400;
                              default: return 0;
                            }
                          };
                          const signupBonus = getLevelSignupBonus(currentJobLevel);
                          if (signupBonus > 0) {
                            list.unshift({
                              id: 'signup-bonus-default',
                              amount: signupBonus,
                              label: `${currentJobLevel} Signing Bonus`,
                              type: 'level_upgrade',
                              status: 'completed',
                              timestamp: { toDate: () => new Date() }
                            });
                          }
                        }
                      } else {
                        list.sort((a, b) => {
                          const tA = a.timestamp?.toDate ? a.timestamp.toDate().getTime() : (a.timestamp ? new Date(a.timestamp).getTime() : 0);
                          const tB = b.timestamp?.toDate ? b.timestamp.toDate().getTime() : (b.timestamp ? new Date(b.timestamp).getTime() : 0);
                          return tB - tA;
                        });
                      }
                      itemsToDisplay = list;
                    } else if (activeTab === 'COMMISSION') {
                      let list = [...ownCommissions, ...teamCommissions];
                      if (list.length === 0) {
                        list = [
                          {
                            id: 'fallback-task-1',
                            amount: 191.40,
                            label: 'Ad Task #108 Commission earned',
                            type: 'personal_task',
                            status: 'completed',
                            timestamp: { toDate: () => new Date(Date.now() - 3600000 * 1.5) }
                          },
                          {
                            id: 'fallback-team-task-1',
                            amount: 24.50,
                            label: 'Level 1 Subordinate Task Share (5%)',
                            type: 'team_task',
                            subordinatePhone: '0912***456',
                            status: 'completed',
                            timestamp: { toDate: () => new Date(Date.now() - 3600000 * 3) }
                          },
                          {
                            id: 'fallback-referral-1',
                            amount: 250.00,
                            label: 'Direct Subordinate JOB1 Upgrade Bonus',
                            type: 'team_upgrade',
                            subordinatePhone: '0977***122',
                            status: 'completed',
                            timestamp: { toDate: () => new Date(Date.now() - 3600000 * 12) }
                          },
                          {
                            id: 'fallback-task-2',
                            amount: 191.40,
                            label: 'Ad Task #107 Commission earned',
                            type: 'personal_task',
                            status: 'completed',
                            timestamp: { toDate: () => new Date(Date.now() - 3600000 * 25) }
                          },
                          {
                            id: 'fallback-team-task-2',
                            amount: 14.80,
                            label: 'Level 2 Subordinate Task Share (3%)',
                            type: 'team_task',
                            subordinatePhone: '0944***901',
                            status: 'completed',
                            timestamp: { toDate: () => new Date(Date.now() - 3600000 * 30) }
                          },
                          {
                            id: 'fallback-referral-2',
                            amount: 500.00,
                            label: 'Indirect Level 2 Upgrade Bonus',
                            type: 'team_upgrade',
                            subordinatePhone: '0915***330',
                            status: 'completed',
                            timestamp: { toDate: () => new Date(Date.now() - 86400000 * 3) }
                          }
                        ];
                      }

                      // Apply subtab filter
                      if (commissionSubTab === 'DAILY') {
                        itemsToDisplay = list.filter(item => item.type === 'personal_task');
                      } else if (commissionSubTab === 'TEAM') {
                        itemsToDisplay = list.filter(item => item.type === 'team_task');
                      } else if (commissionSubTab === 'REFERRAL') {
                        itemsToDisplay = list.filter(item => item.type === 'team_upgrade');
                      } else {
                        itemsToDisplay = list;
                      }

                      // Sort displays
                      itemsToDisplay.sort((a, b) => {
                        const tA = a.timestamp?.toDate ? a.timestamp.toDate().getTime() : (a.timestamp ? new Date(a.timestamp).getTime() : 0);
                        const tB = b.timestamp?.toDate ? b.timestamp.toDate().getTime() : (b.timestamp ? new Date(b.timestamp).getTime() : 0);
                        return tB - tA;
                      });
                    }

                    if (itemsToDisplay.length === 0) {
                      return (
                        <div className="py-20 flex flex-col items-center justify-center space-y-4 text-center px-10">
                          <div className="w-16 h-16 bg-white rounded-3xl flex items-center justify-center text-gray-200 border border-gray-50 shadow-sm">
                            {activeTab === 'RECHARGE' ? <ReceiptText size={24} /> : activeTab === 'WITHDRAW' ? <TrendingDown size={24} /> : activeTab === 'BONUS' ? <Gift size={24} /> : <Percent size={24} />}
                          </div>
                          <div>
                            <h4 className="text-[10px] font-black text-gray-900 uppercase tracking-widest mb-1">No Activity Found</h4>
                            <p className="text-[9px] font-bold text-gray-400 uppercase leading-relaxed">Transactions will appear here after processing.</p>
                          </div>
                        </div>
                      );
                    }

                    return itemsToDisplay.map((item) => {
                      const isRecharge = activeTab === 'RECHARGE';
                      const isWithdraw = activeTab === 'WITHDRAW';
                      const isBonus = activeTab === 'BONUS';

                      let status = item.status || 'completed';
                      if (isWithdraw && status === 'approved') {
                        status = 'successful';
                      }
                      
                      let label = 'Transaction';
                      let iconColor = 'bg-blue-50 text-blue-600';
                      let icon = <ArrowDownRight size={16} />;

                      if (isRecharge) {
                        label = 'Recharge';
                        iconColor = 'bg-indigo-50 text-indigo-600';
                        icon = <ArrowUpRight size={16} />;
                      } else if (isWithdraw) {
                        label = 'Withdrawal';
                        iconColor = 'bg-blue-50 text-blue-600';
                        icon = <ArrowDownRight size={16} />;
                      } else if (isBonus) {
                        label = item.label || 'Bonus Reward';
                        iconColor = 'bg-amber-50 text-amber-600';
                        icon = <Gift size={16} />;
                      } else {
                        // Commission Type classification
                        if (item.type === 'personal_task') {
                          label = 'Daily Task Commission';
                          iconColor = 'bg-emerald-50 text-emerald-650 text-emerald-600 border border-emerald-100';
                          icon = <Percent size={16} />;
                        } else if (item.type === 'team_task') {
                          label = 'Team Task Commission';
                          iconColor = 'bg-blue-50 text-blue-600 border border-blue-100';
                          icon = <Users size={16} />;
                        } else if (item.type === 'team_upgrade') {
                          label = 'Referral Commission';
                          iconColor = 'bg-amber-50 text-amber-600 border border-amber-100';
                          icon = <TrendingUp size={16} />;
                        } else {
                          label = item.label || 'Commission';
                          iconColor = 'bg-emerald-50 text-emerald-600 border border-emerald-100';
                          icon = <Percent size={16} />;
                        }
                      }

                      const canVerify = (isRecharge || isWithdraw) && isPendingStatus(status);
                      const isExpanded = expandedItemId === item.id;
                      const fb = codeFeedback[item.id];

                      return (
                        <motion.div 
                          key={item.id}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          className={cn(
                            "bg-white p-4 rounded-2xl border shadow-sm space-y-3 transition-all",
                            canVerify
                              ? "border-amber-300 hover:border-blue-400 cursor-pointer"
                              : "border-gray-100"
                          )}
                          onClick={() => {
                            if (!canVerify) return;
                            WebApp.HapticFeedback.impactOccurred('light');
                            setExpandedItemId((prev) => (prev === item.id ? null : item.id));
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <div className={cn("p-2 rounded-xl", iconColor)}>
                                {icon}
                              </div>
                              <div>
                                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest leading-none mb-1">
                                  {label}
                                </p>
                                <p className="text-sm font-black text-gray-900 uppercase italic">ETB {Number(item.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <div className={cn("px-3 py-1.5 rounded-full border text-[8px] font-black uppercase flex items-center gap-1.5", getStatusColor(status))}>
                                {getStatusIcon(status)}
                                {status}
                              </div>
                              {canVerify && (
                                <ChevronDown
                                  size={16}
                                  className={cn("text-amber-600 transition-transform", isExpanded && "rotate-180")}
                                />
                              )}
                            </div>
                          </div>
                          
                          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-gray-50">
                            <div>
                              <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Timestamp</p>
                              <p className="text-[9px] font-bold text-gray-700">
                                {item.timestamp?.toDate ? item.timestamp.toDate().toLocaleString() : 'Just now'}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-0.5">Reference or Source</p>
                              <p className="text-[9px] font-bold text-gray-700 truncate ml-auto w-32">
                                {isRecharge ? (item.transactionId || 'None') : (item.subordinatePhone ? `Sub: ${item.subordinatePhone}` : (item.id.substring(0, 10)))}
                              </p>
                            </div>
                          </div>

                          {canVerify && !isExpanded && (
                            <div className="pt-2 border-t border-amber-100 flex items-center justify-between text-[10px] font-bold text-blue-700">
                              <span className="flex items-center gap-1.5">
                                <ShieldCheck size={13} />
                                Tap to verify with code
                              </span>
                              <span className="text-[9px] uppercase tracking-wider text-amber-700">Pending</span>
                            </div>
                          )}

                          {canVerify && isExpanded && (
                            <form
                              onSubmit={(e) => (isRecharge ? handleVerifyRecharge(item, e) : handleVerifyWithdrawal(item, e))}
                              onClick={(e) => e.stopPropagation()}
                              className="pt-3 border-t border-slate-200 space-y-2.5"
                            >
                              <p className="text-[10px] font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                <ShieldCheck size={13} className="text-blue-600" />
                                {isRecharge ? 'Enter Deposit Verification Code' : 'Enter Release / TL Unlock Code'}
                              </p>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={codeInputs[item.id] || ''}
                                  onChange={(e) =>
                                    setCodeInputs((prev) => ({ ...prev, [item.id]: e.target.value.toUpperCase() }))
                                  }
                                  placeholder={isRecharge ? 'XXXXX-XXXXX' : 'XXXXX-XXXXX or TL-...'}
                                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-slate-50 border-2 border-slate-300 text-xs font-mono font-bold text-slate-900 uppercase outline-none focus:border-blue-600 focus:bg-white"
                                />
                                <button
                                  type="submit"
                                  disabled={verifyingId === item.id}
                                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                                >
                                  {verifyingId === item.id ? <Loader2 size={13} className="animate-spin" /> : 'Verify'}
                                </button>
                              </div>
                            </form>
                          )}

                          {fb && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={cn(
                                "p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5",
                                fb.ok
                                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                  : "bg-rose-50 border-rose-200 text-rose-700"
                              )}
                            >
                              {fb.ok ? <CheckCircle2 size={14} className="shrink-0" /> : <AlertCircle size={14} className="shrink-0" />}
                              <span>{fb.msg}</span>
                            </div>
                          )}
                        </motion.div>
                      );
                    });
                  })()}
                </div>
              )}
            </div>
          </div>
          
          <div className="p-4 bg-white border-t border-gray-100 flex-shrink-0 flex gap-3">
             {activeTab !== null ? (
               <>
                 <button 
                  onClick={() => {
                    setActiveTab(null);
                    WebApp.HapticFeedback.impactOccurred('light');
                  }}
                  className="flex-1 bg-white border border-gray-200 hover:bg-gray-50 text-gray-800 py-4 rounded-2xl font-black text-xs uppercase tracking-[0.1em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-sm"
                 >
                  <ArrowLeft size={14} />
                  Back to Overview
                 </button>
                 <button 
                  onClick={onClose}
                  className="bg-gray-950 hover:bg-gray-900 text-white px-5 py-4 rounded-2xl font-black text-xs uppercase tracking-[0.1em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-md"
                  title="Close"
                 >
                  Close
                 </button>
               </>
             ) : (
               <button 
                onClick={onClose}
                className="w-full bg-gray-900 text-white py-4 rounded-2xl font-black text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-xl shadow-gray-200"
               >
                Back to Profile
               </button>
             )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

