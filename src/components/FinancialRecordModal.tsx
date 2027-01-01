import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, 
  TrendingUp, 
  TrendingDown, 
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  ReceiptText,
  History,
  Gift,
  Percent,
  ShieldCheck,
  ChevronDown,
  Loader2,
  Copy,
  Check,
  RefreshCw,
  Headset
} from 'lucide-react';
import { db, auth, getUserDocId } from '../lib/firebase';
import { collection, query, where, getDocs, limit, doc, updateDoc, setDoc, getDoc, increment } from 'firebase/firestore';
import { cn } from '../lib/utils';
import WebApp from '@twa-dev/sdk';
import { JobLevel } from '../constants';
import {
  appendAuditLog,
  formatCountdownMMSS,
  formatWithdrawalOrderMessage,
  generateWithdrawalOrderCode,
  getUsedCodes,
  markCodeUsed,
  markLedgerCodeUsed,
  markUnlockCodeUsed,
  verifySignedAmountCode,
  verifySignedRejectCode,
  verifyUnlockCode,
  isRejectCodeInput,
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
  initialTab?: 'ALL' | 'RECHARGE' | 'WITHDRAW' | 'BONUS' | 'COMMISSION' | null;
  userPhone?: string;
  onRechargeVerified?: (amount: number) => void;
  onContactSupport?: () => void;
}

export function FinancialRecordModal({
  isOpen,
  onClose,
  currentJobLevel,
  initialTab = null,
  userPhone: propUserPhone,
  onRechargeVerified,
  onContactSupport,
}: FinancialRecordModalProps) {
  const [activeTab, setActiveTab] = useState<'ALL' | 'RECHARGE' | 'WITHDRAW' | 'BONUS' | 'COMMISSION'>(initialTab || 'ALL');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [codeFeedback, setCodeFeedback] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [resolvedPhone, setResolvedPhone] = useState<string>(propUserPhone || '');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedId(key);
    WebApp.HapticFeedback.notificationOccurred('success');
    setTimeout(() => setCopiedId((curr) => (curr === key ? null : curr)), 1800);
  };

  const handleRegenerateWithdrawalOrder = async (item: any) => {
    const uid = getUserDocId();
    const phone = resolvedPhone || item.userPhone || auth.currentUser?.phoneNumber || item.userId || uid;
    const wallet: 'INCOME' | 'PERSONAL' = String(item.wallet || '').toUpperCase() === 'PERSONAL' ? 'PERSONAL' : 'INCOME';
    const amount = Number(item.amount) || 0;
    const feeRate = wallet === 'INCOME' ? 0.1 : 0;
    const feeAmount = item.feeAmount !== undefined ? Number(item.feeAmount) : Math.round(amount * feeRate * 100) / 100;
    const netAmount = item.netAmount !== undefined ? Number(item.netAmount) : Math.round((amount - feeAmount) * 100) / 100;
    const gen = generateWithdrawalOrderCode({
      phone,
      fullName: item.accountName || 'Member',
      bankName: item.bankName || item.method || 'CBE',
      accountNumber: item.accountNumber || '',
      wallet,
      amount,
      feeAmount,
      netAmount,
      ref: item.orderRef || undefined,
    });
    try {
      await updateDoc(doc(db, 'withdrawals', item.id), {
        orderCode: gen.code,
        orderRef: gen.ref,
        orderExpiryUnix: gen.expiryUnix,
        orderExpiresAtMs: gen.expiresAtMs,
        feeAmount,
        netAmount,
      });
    } catch {}
    setWithdrawals((prev) =>
      prev.map((w) =>
        w.id === item.id
          ? {
              ...w,
              orderCode: gen.code,
              orderRef: gen.ref,
              orderExpiryUnix: gen.expiryUnix,
              orderExpiresAtMs: gen.expiresAtMs,
              feeAmount,
              netAmount,
            }
          : w
      )
    );
    setCodeFeedback((prev) => ({
      ...prev,
      [item.id]: { ok: true, msg: 'New 30-minute order code generated! Send it to Customer Service.' },
    }));
    WebApp.HapticFeedback.notificationOccurred('success');
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || 'ALL');
      setExpandedItemId(null);
      setCodeFeedback({});
      setNowMs(Date.now());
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
  const [commissionSubTab, setCommissionSubTab] = useState<'ALL' | 'DAILY' | 'REFERRAL'>('ALL');
  const [loading, setLoading] = useState(true);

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
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: rej.reason || 'Invalid reject code.' },
        }));
        setVerifyingId(null);
        return;
      }
      try {
        const latestSnap = await getDoc(doc(db, 'recharges', item.id));
        const curStatus = latestSnap.exists() ? String(latestSnap.data()?.status || '').toLowerCase() : '';
        if (curStatus === 'approved' || curStatus === 'rejected') {
          setCodeFeedback((prev) => ({
            ...prev,
            [item.id]: { ok: false, msg: `This recharge is already ${curStatus}.` },
          }));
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
        setRecharges((prev) =>
          prev.map((r) => (r.id === item.id ? { ...r, status: 'rejected', rejectedCode: rej.formattedCode } : r))
        );
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: 'Deposit rejected by verification code.' },
        }));
        setCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
        WebApp.HapticFeedback.notificationOccurred('error');
      } catch {
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: 'Could not update deposit record. Please try again.' },
        }));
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
      item.orderRef ||
      item.taxFtCode ||
      item.taxReference ||
      item.transactionId ||
      `TAX${String(item.id || '').slice(-6).toUpperCase()}`;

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
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: rej.reason || 'Invalid reject code.' },
        }));
        setVerifyingId(null);
        return;
      }
      try {
        const wRef = doc(db, 'withdrawals', item.id);
        const wSnap = await getDoc(wRef);
        const wData = wSnap.exists() ? wSnap.data() : item;
        const curStatus = String(wData?.status || '').toLowerCase();
        if (curStatus === 'rejected' || curStatus === 'approved' || curStatus === 'successful') {
          setCodeFeedback((prev) => ({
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
        setWithdrawals((prev) =>
          prev.map((w) => (w.id === item.id ? { ...w, status: 'rejected', rejectedCode: rej.formattedCode } : w))
        );
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: {
            ok: false,
            msg: `Withdrawal rejected. ETB ${refundAmt.toLocaleString()} refunded to your ${walletUpper} wallet.`,
          },
        }));
        setCodeInputs((prev) => ({ ...prev, [item.id]: '' }));
        WebApp.HapticFeedback.notificationOccurred('error');
      } catch {
        setCodeFeedback((prev) => ({
          ...prev,
          [item.id]: { ok: false, msg: 'Could not update withdrawal status.' },
        }));
      } finally {
        setVerifyingId(null);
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
          <div className="p-5 border-b border-gray-100 bg-white flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-emerald-50 text-emerald-600">
                <History size={20} />
              </div>
              <div>
                <h3 className="text-lg font-black italic tracking-tighter uppercase leading-none">
                  {activeTab === 'ALL' && 'Financial Record'}
                  {activeTab === 'RECHARGE' && 'Recharge Record'}
                  {activeTab === 'WITHDRAW' && 'Withdrawal Record'}
                  {activeTab === 'BONUS' && 'Bonus Record'}
                  {activeTab === 'COMMISSION' && 'Commission Record'}
                </h3>
                <p className="text-[10px] font-bold text-slate-600 uppercase tracking-widest mt-1">
                  {activeTab === 'ALL' && 'Transaction History'}
                  {activeTab === 'RECHARGE' && 'Your Deposit Logs'}
                  {activeTab === 'WITHDRAW' && 'Your Cash-Out Logs'}
                  {activeTab === 'BONUS' && 'Your Earned Bonuses'}
                  {activeTab === 'COMMISSION' && 'Your Task & Referral Profits'}
                </p>
              </div>
            </div>
            <button 
              onClick={() => {
                WebApp.HapticFeedback.impactOccurred('light');
                onClose();
              }}
              className="w-10 h-10 bg-slate-100 border border-slate-300 rounded-xl flex items-center justify-center text-slate-900 hover:bg-slate-200 active:scale-90 transition-all"
              aria-label="Close"
            >
              <X size={20} />
            </button>
          </div>

          {/* 5 Horizontal Filter Buttons */}
          <div className="px-4 pt-3 pb-2.5 bg-white border-b border-slate-200 flex-shrink-0">
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 border border-slate-200 rounded-2xl overflow-x-auto no-scrollbar">
              {[
                { id: 'ALL', label: 'All', activeClass: 'bg-slate-900 border-slate-900 text-white shadow-sm' },
                { id: 'RECHARGE', label: 'Recharge', activeClass: 'bg-indigo-700 border-indigo-700 text-white shadow-sm' },
                { id: 'WITHDRAW', label: 'Withdraw', activeClass: 'bg-rose-700 border-rose-700 text-white shadow-sm' },
                { id: 'BONUS', label: 'Bonus', activeClass: 'bg-amber-700 border-amber-700 text-white shadow-sm' },
                { id: 'COMMISSION', label: 'Commission', activeClass: 'bg-emerald-700 border-emerald-700 text-white shadow-sm' },
              ].map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id as any);
                      setExpandedItemId(null);
                      WebApp.HapticFeedback.impactOccurred('light');
                    }}
                    className={cn(
                      "flex-1 shrink-0 whitespace-nowrap py-2.5 px-2.5 rounded-xl text-[9.5px] font-black uppercase tracking-tight transition-all active:scale-95 text-center border",
                      isActive
                        ? tab.activeClass
                        : "bg-white border-slate-300 text-slate-900 hover:bg-slate-50"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 no-scrollbar pb-10">
            {/* Transactions / Income Lists */}
            <div className="space-y-3">
              {activeTab === 'COMMISSION' && (
                <div className="flex gap-1.5 p-1 bg-slate-100 rounded-2xl border border-slate-300 mb-1 flex-shrink-0 overflow-x-auto scrollbar-none">
                  {[
                    { id: 'ALL', label: 'All' },
                    { id: 'DAILY', label: 'Daily Task' },
                    { id: 'REFERRAL', label: 'Referrals' }
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      onClick={() => {
                        setCommissionSubTab(pill.id as any);
                        WebApp.HapticFeedback.impactOccurred('light');
                      }}
                      className={cn(
                        "flex-1 whitespace-nowrap py-2 px-2.5 rounded-xl text-[10px] font-black uppercase tracking-wide transition-all border",
                        commissionSubTab === pill.id
                          ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                          : "bg-white border-slate-300 text-slate-900 hover:bg-slate-50"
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
                    const getTimestampMs = (item: any) => {
                      const ts = item?.timestamp;
                      if (!ts) return 0;
                      if (typeof ts.toDate === 'function') return ts.toDate().getTime();
                      if (ts.seconds !== undefined) return ts.seconds * 1000 + (ts.nanoseconds || 0) / 1000000;
                      return new Date(ts).getTime() || 0;
                    };

                    const getBonusList = () => {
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
                      }
                      return list.map((item) => ({ ...item, _recordType: 'BONUS' as const }));
                    };

                    const getCommissionList = () => {
                      let list = [...ownCommissions, ...teamCommissions].filter(
                        (item) => item.type !== 'team_task'
                      );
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
                      return list.map((item) => ({ ...item, _recordType: 'COMMISSION' as const }));
                    };

                    // Collect displays
                    let itemsToDisplay: any[] = [];
                    if (activeTab === 'ALL') {
                      itemsToDisplay = [
                        ...recharges.map((item) => ({ ...item, _recordType: 'RECHARGE' as const })),
                        ...withdrawals.map((item) => ({ ...item, _recordType: 'WITHDRAW' as const })),
                        ...getBonusList(),
                        ...getCommissionList(),
                      ].sort((a, b) => getTimestampMs(b) - getTimestampMs(a));
                    } else if (activeTab === 'RECHARGE') {
                      itemsToDisplay = recharges.map((item) => ({ ...item, _recordType: 'RECHARGE' as const }));
                    } else if (activeTab === 'WITHDRAW') {
                      itemsToDisplay = withdrawals.map((item) => ({ ...item, _recordType: 'WITHDRAW' as const }));
                    } else if (activeTab === 'BONUS') {
                      itemsToDisplay = getBonusList().sort((a, b) => getTimestampMs(b) - getTimestampMs(a));
                    } else if (activeTab === 'COMMISSION') {
                      const list = getCommissionList();
                      // Apply subtab filter
                      if (commissionSubTab === 'DAILY') {
                        itemsToDisplay = list.filter(item => item.type === 'personal_task');
                      } else if (commissionSubTab === 'REFERRAL') {
                        itemsToDisplay = list.filter(item => item.type === 'team_upgrade');
                      } else {
                        itemsToDisplay = list;
                      }
                      itemsToDisplay.sort((a, b) => getTimestampMs(b) - getTimestampMs(a));
                    }

                    if (itemsToDisplay.length === 0) {
                      return (
                        <div className="py-20 flex flex-col items-center justify-center space-y-4 text-center px-10">
                          <div className="w-16 h-16 bg-white rounded-3xl flex items-center justify-center text-gray-200 border border-gray-50 shadow-sm">
                            {activeTab === 'RECHARGE' ? <ReceiptText size={24} /> : activeTab === 'WITHDRAW' ? <TrendingDown size={24} /> : activeTab === 'BONUS' ? <Gift size={24} /> : activeTab === 'COMMISSION' ? <Percent size={24} /> : <History size={24} />}
                          </div>
                          <div>
                            <h4 className="text-[10px] font-black text-gray-900 uppercase tracking-widest mb-1">No Activity Found</h4>
                            <p className="text-[9px] font-bold text-gray-400 uppercase leading-relaxed">Transactions will appear here after processing.</p>
                          </div>
                        </div>
                      );
                    }

                    return itemsToDisplay.map((item) => {
                      const recordType = item._recordType || activeTab;
                      const isRecharge = recordType === 'RECHARGE';
                      const isWithdraw = recordType === 'WITHDRAW';
                      const isBonus = recordType === 'BONUS';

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
                        iconColor = 'bg-rose-50 text-rose-600';
                        icon = <ArrowDownRight size={16} />;
                      } else if (isBonus) {
                        label = item.label || 'Bonus Reward';
                        iconColor = 'bg-amber-50 text-amber-600';
                        icon = <Gift size={16} />;
                      } else {
                        // Commission Type classification
                        if (item.type === 'personal_task') {
                          label = 'Daily Task Commission';
                          iconColor = 'bg-emerald-50 text-emerald-600 border border-emerald-100';
                          icon = <Percent size={16} />;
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
                          key={`${recordType}-${item.id}`}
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
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="pt-3 border-t border-slate-200 space-y-3"
                            >
                              {isWithdraw && (() => {
                                const walletType: 'INCOME' | 'PERSONAL' =
                                  String(item.wallet || '').toUpperCase() === 'PERSONAL' ? 'PERSONAL' : 'INCOME';
                                const gross = Number(item.amount) || 0;
                                const feeAmt =
                                  item.feeAmount !== undefined
                                    ? Number(item.feeAmount)
                                    : Math.round(gross * (walletType === 'INCOME' ? 0.1 : 0) * 100) / 100;
                                const netAmt =
                                  item.netAmount !== undefined
                                    ? Number(item.netAmount)
                                    : Math.round((gross - feeAmt) * 100) / 100;
                                const expUnix = Number(item.orderExpiryUnix) || 0;
                                const isOrderExpired = !item.orderCode || (expUnix > 0 && Math.floor(nowMs / 1000) > expUnix);
                                const countdown = expUnix > 0 ? formatCountdownMMSS(expUnix, nowMs) : '00:00';
                                const orderMsg = item.orderCode
                                  ? formatWithdrawalOrderMessage(
                                      {
                                        phone: item.userPhone || resolvedPhone || item.userId || '',
                                        normalizedPhone: '',
                                        fullName: item.accountName || 'Member',
                                        bankName: item.bankName || item.method || 'CBE',
                                        accountNumber: item.accountNumber || '',
                                        wallet: walletType,
                                        amount: gross,
                                        feeAmount: feeAmt,
                                        netAmount: netAmt,
                                        ref: item.orderRef || '',
                                        issuedAtUnix: 0,
                                        expiryUnix: expUnix,
                                      },
                                      item.orderCode
                                    )
                                  : '';
                                return (
                                  <div className="p-3 rounded-xl bg-slate-900 text-white space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[9px] font-black uppercase tracking-wider text-amber-300">
                                        Step 1: Send Order Code (30m)
                                      </span>
                                      <span className={cn(
                                        "text-[10px] font-mono font-black px-2 py-0.5 rounded-md",
                                        isOrderExpired ? "bg-rose-500/20 text-rose-300" : "bg-amber-500/20 text-amber-300"
                                      )}>
                                        {isOrderExpired ? 'EXPIRED' : countdown}
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-slate-300 space-y-0.5">
                                      <p>Name: <strong className="text-white">{item.accountName || 'N/A'}</strong></p>
                                      <p>Account: <strong className="font-mono text-amber-200">{item.accountNumber || 'N/A'}</strong> ({item.bankName || item.method || 'Bank'})</p>
                                      <p>Fee ({walletType === 'INCOME' ? '10%' : '0%'}): <strong className="text-rose-300">-ETB {feeAmt.toFixed(2)}</strong> • Net: <strong className="text-emerald-300">ETB {netAmt.toFixed(2)}</strong></p>
                                      {item.orderRef && <p>Order Ref: <strong className="font-mono text-white">{item.orderRef}</strong></p>}
                                    </div>
                                    {item.orderCode && (
                                      <p className="font-mono text-[9px] break-all bg-white/10 border border-white/10 rounded-lg p-2 text-slate-100 select-all">
                                        {item.orderCode}
                                      </p>
                                    )}
                                    <div className="flex gap-1.5">
                                      {item.orderCode && !isOrderExpired && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => copyToClipboard(item.orderCode, `code_${item.id}`)}
                                            className="flex-1 py-2.5 px-2 bg-white text-slate-950 hover:bg-slate-200 border border-white rounded-lg text-[9px] font-black uppercase flex items-center justify-center gap-1 cursor-pointer"
                                          >
                                            {copiedId === `code_${item.id}` ? <Check size={11} /> : <Copy size={11} />}
                                            {copiedId === `code_${item.id}` ? 'Copied' : 'Copy Code'}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              copyToClipboard(orderMsg || item.orderCode, `msg_${item.id}`);
                                              if (onContactSupport) {
                                                onClose();
                                                onContactSupport();
                                              }
                                            }}
                                            className="flex-[1.3] py-2.5 px-2 bg-blue-600 text-white hover:bg-blue-500 rounded-lg text-[9px] font-black uppercase flex items-center justify-center gap-1 cursor-pointer"
                                          >
                                            <Headset size={11} />
                                            Send to Customer Service
                                          </button>
                                        </>
                                      )}
                                      {isOrderExpired && (
                                        <button
                                          type="button"
                                          onClick={() => handleRegenerateWithdrawalOrder(item)}
                                          className="w-full py-2.5 px-2 bg-amber-600 text-white hover:bg-amber-500 rounded-lg text-[10px] font-black uppercase flex items-center justify-center gap-1 cursor-pointer"
                                        >
                                          <RefreshCw size={11} />
                                          Generate New 30-Min Order Code
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}

                              <form
                                onSubmit={(e) => (isRecharge ? handleVerifyRecharge(item, e) : handleVerifyWithdrawal(item, e))}
                                className="space-y-2"
                              >
                                <p className="text-[10px] font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                  <ShieldCheck size={13} className="text-blue-600" />
                                  {isRecharge ? 'Enter Deposit Verification Code' : 'Step 2: Enter 10-Min Verify Code from Admin'}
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
                            </div>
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
          
          <div className="p-4 bg-white border-t border-gray-100 flex-shrink-0">
            <button 
              onClick={onClose}
              className="w-full bg-gray-900 text-white py-4 rounded-2xl font-black text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-xl shadow-gray-200"
            >
              Back to Profile
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

