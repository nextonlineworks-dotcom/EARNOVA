import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Send,
  CreditCard,
  CheckCircle2,
  Phone,
  Copy,
  Share2,
  Gift,
  Check,
  ShieldCheck,
  History,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { collection, doc, updateDoc, increment, addDoc, serverTimestamp } from 'firebase/firestore';
import { db, getUserDocId } from '../lib/firebase';
import {
  APP_NAME,
  SHARE_BALANCE_FEE_PERCENT,
  SHARE_BALANCE_PREFIX,
  SHARE_BALANCE_TTL_SECONDS,
  generateShareBalanceCode,
  isRegularUserLevel,
  maskInviterPhone,
  normalizeInvitePhone,
  verifyShareBalanceCode,
} from '../utils/inviteGiftCodeEngine';
import {
  PerUserShareBalanceState,
  copyToClipboardSafe,
  getGlobalUsedShareBalanceKeys,
  getShareBalanceStateForPhone,
  recordClaimedShareBalanceCode,
  recordSentShareBalanceCode,
  shareInviteText,
  withInviteMutex,
} from '../utils/inviteStorage';

interface ShareBalanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  personalBalance: number;
  incomeBalance: number;
  currentUserPhone: string;
  currentJobLevel?: string;
  onShareSuccess: (amount: number, fee: number, sourceWallet: 'personal' | 'income', code: string) => void;
  onClaimSuccess?: (amount: number, code: string) => void;
  t: any;
}

export function ShareBalanceModal({
  isOpen,
  onClose,
  personalBalance,
  incomeBalance,
  currentUserPhone,
  currentJobLevel,
  onShareSuccess,
  onClaimSuccess,
}: ShareBalanceModalProps) {
  const isRegularUser = isRegularUserLevel(currentJobLevel);
  const [activeTab, setActiveTab] = useState<'send' | 'claim'>('send');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [sourceWallet, setSourceWallet] = useState<'personal' | 'income'>('personal');
  const [claimInput, setClaimInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [historyState, setHistoryState] = useState<PerUserShareBalanceState>({ sentCodes: [], claimedCodes: [] });
  const [nowSeconds, setNowSeconds] = useState<number>(() => Math.floor(Date.now() / 1000));

  const [generatedData, setGeneratedData] = useState<{
    amount: number;
    fee: number;
    receiverPhone: string;
    receiverMaskedPhone: string;
    sourceWallet: 'personal' | 'income';
    code: string;
    expiresAt: number;
  } | null>(null);

  const [claimedData, setClaimedData] = useState<{
    amount: number;
    senderMaskedPhone: string;
    code: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNowSeconds(Math.floor(Date.now() / 1000));
    const timer = setInterval(() => setNowSeconds(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setReceiverPhone('');
      setAmountStr('');
      setClaimInput('');
      setSourceWallet('personal');
      setError(null);
      setGeneratedData(null);
      setClaimedData(null);
      setCopiedCode(null);
      setHistoryState(getShareBalanceStateForPhone(currentUserPhone));
    }
  }, [isOpen, currentUserPhone]);

  const formatRemaining = (expiresAtSec?: number, createdAtIso?: string) => {
    const exp =
      expiresAtSec ||
      (createdAtIso ? Math.floor(new Date(createdAtIso).getTime() / 1000) + SHARE_BALANCE_TTL_SECONDS : 0);
    const diff = exp - nowSeconds;
    if (diff <= 0) return { expired: true, label: 'Expired' };
    const mins = Math.floor(diff / 60);
    const secs = diff % 60;
    return {
      expired: false,
      label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    };
  };

  const amount = Math.round((Number(amountStr) || 0) * 100) / 100;
  const fee = Math.round(amount * SHARE_BALANCE_FEE_PERCENT * 100) / 100;
  const totalDeducted = Math.round((amount + fee) * 100) / 100;
  const currentAvailableBalance = sourceWallet === 'personal' ? personalBalance : incomeBalance;

  const handleCopy = async (code: string) => {
    const ok = await copyToClipboardSafe(code);
    if (ok) {
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2200);
    }
  };

  const handleShareCode = async (code: string, amt: number) => {
    const msg =
      `💸 ${APP_NAME} Balance Transfer Code\n\n` +
      `Amount: ETB ${amt.toFixed(2)}\n` +
      `⏱ Valid for 10 minutes only!\n` +
      `Open Share Balance → Claim Code in ${APP_NAME} and paste this code to claim into your Income Wallet:\n\n` +
      `\`${code}\``;
    await shareInviteText(msg, `${APP_NAME} Balance Code`);
  };

  const handleGenerateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isRegularUser) {
      setError('Regular Users Only (JOB1+). Only regular users can generate or share balance codes.');
      return;
    }

    const cleanPhone = receiverPhone.trim();
    if (!cleanPhone) {
      setError('Please enter the receiver phone number.');
      return;
    }

    const normSender = normalizeInvitePhone(currentUserPhone);
    const normReceiver = normalizeInvitePhone(cleanPhone);
    if (!normSender) {
      setError('Your account phone number is missing. Please log in again.');
      return;
    }
    if (!normReceiver || normReceiver.length < 7) {
      setError('Please enter a valid receiver phone number.');
      return;
    }
    if (normSender === normReceiver) {
      setError('You cannot share balance with your own phone number.');
      return;
    }
    if (!(amount > 0)) {
      setError('Please enter a transfer amount greater than 0.');
      return;
    }
    if (totalDeducted > currentAvailableBalance) {
      setError(
        `Insufficient balance. You need ETB ${totalDeducted.toFixed(2)} (including 5% fee) in your ${
          sourceWallet === 'personal' ? 'Personal' : 'Income'
        } Wallet, but you only have ETB ${currentAvailableBalance.toFixed(2)}.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await withInviteMutex(async () => {
        const senderDocId = getUserDocId();
        if (!senderDocId) {
          throw new Error('You must be logged in to perform this action.');
        }

        const generated = generateShareBalanceCode({
          senderPhone: currentUserPhone,
          receiverPhone: cleanPhone,
          amount,
        });

        const maskedReceiver = maskInviterPhone(cleanPhone);

        await updateDoc(doc(db, 'users', senderDocId), {
          [sourceWallet]: increment(-totalDeducted),
        });

        await addDoc(collection(db, 'bonuses'), {
          userId: senderDocId,
          amount: -totalDeducted,
          type: 'share_sent',
          label: `Share Balance code for ${maskedReceiver} from ${
            sourceWallet === 'personal' ? 'Personal' : 'Income'
          } Wallet (5% fee)`,
          timestamp: serverTimestamp(),
        });

        const nextHistory = await recordSentShareBalanceCode(currentUserPhone, {
          dedupeKey: generated.dedupeKey,
          receiverPhone: cleanPhone,
          receiverMaskedPhone: maskedReceiver,
          amount: generated.amount,
          fee,
          sourceWallet,
          code: generated.code,
          createdAt: new Date().toISOString(),
          expiresAt: generated.expiresAt,
        });
        setHistoryState(nextHistory);

        onShareSuccess(generated.amount, fee, sourceWallet, generated.code);
        setGeneratedData({
          amount: generated.amount,
          fee,
          receiverPhone: cleanPhone,
          receiverMaskedPhone: maskedReceiver,
          sourceWallet,
          code: generated.code,
          expiresAt: generated.expiresAt,
        });
      });
    } catch (err: any) {
      console.error('Error generating share balance code:', err);
      setError(err?.message || 'Could not generate balance code. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClaimCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isRegularUser) {
      setError('Regular Users Only (JOB1+). Only regular users can claim shared balance codes.');
      return;
    }

    if (!claimInput.trim()) {
      setError(`Please paste a valid ${SHARE_BALANCE_PREFIX}... balance code.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const usedKeys = getGlobalUsedShareBalanceKeys();
      const verified = verifyShareBalanceCode(claimInput, currentUserPhone, usedKeys);
      if (verified.ok === false) {
        setError(verified.reason);
        setIsSubmitting(false);
        return;
      }

      const receiverDocId = getUserDocId();
      if (!receiverDocId) {
        setError('You must be logged in to claim a balance code.');
        setIsSubmitting(false);
        return;
      }

      const { amount: claimedAmount, code, dedupeKey, senderPhoneKey } = verified.data;
      const recorded = await recordClaimedShareBalanceCode(currentUserPhone, {
        dedupeKey,
        senderPhoneKey,
        amount: claimedAmount,
        code,
        claimedAt: new Date().toISOString(),
      });

      if (recorded.ok === false) {
        setError(recorded.reason || 'This balance code has already been claimed.');
        setIsSubmitting(false);
        return;
      }

      await updateDoc(doc(db, 'users', receiverDocId), {
        income: increment(claimedAmount),
      });

      await addDoc(collection(db, 'bonuses'), {
        userId: receiverDocId,
        amount: claimedAmount,
        type: 'share_received',
        label: `Claimed Share Balance code from ${maskInviterPhone(`0${senderPhoneKey}`)}`,
        timestamp: serverTimestamp(),
      });

      setHistoryState(recorded.state);
      setClaimedData({
        amount: claimedAmount,
        senderMaskedPhone: maskInviterPhone(`0${senderPhoneKey}`),
        code,
      });
      setClaimInput('');
      if (onClaimSuccess) onClaimSuccess(claimedAmount, code);
    } catch (err: any) {
      console.error('Error claiming share balance code:', err);
      setError(err?.message || 'Could not claim balance code. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/65 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 100 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className="bg-white w-full sm:max-w-md rounded-t-[32px] sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
          >
            {/* Header */}
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-slate-950 rounded-xl flex items-center justify-center text-white shadow-sm">
                  <Send size={19} className="stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-950 uppercase tracking-tight">Share Balance</h3>
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none mt-0.5">
                    Transfer code · send &amp; claim
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-2 hover:bg-slate-200 rounded-full text-slate-600 transition-colors"
                disabled={isSubmitting}
              >
                <X size={20} />
              </button>
            </div>

            {/* Tabs */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-2 gap-1.5 bg-slate-200 p-1 rounded-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('send');
                    setError(null);
                    setClaimedData(null);
                  }}
                  className={cn(
                    'py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5',
                    activeTab === 'send'
                      ? 'bg-slate-950 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white/60'
                  )}
                >
                  <Send size={13} />
                  Generate Code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('claim');
                    setError(null);
                    setGeneratedData(null);
                  }}
                  className={cn(
                    'py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5',
                    activeTab === 'claim'
                      ? 'bg-emerald-700 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-white/60'
                  )}
                >
                  <Gift size={13} />
                  Claim Code
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="overflow-y-auto p-5 space-y-4">
              {/* Clear Regular Users Only Notice */}
              <div className="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-300 flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-amber-700 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-snug text-amber-950">
                  <p className="font-black uppercase tracking-wide text-amber-900">
                    Regular Users Only (JOB1+)
                  </p>
                  <p className="font-semibold mt-0.5">
                    Only Regular Users can share or claim balance. Your balance is deducted immediately when you generate a code — if sent to a non-regular user or if it expires, the money will be lost and cannot be refunded.
                  </p>
                </div>
              </div>

              {activeTab === 'send' ? (
                generatedData ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="space-y-4 py-2 text-center"
                  >
                    <div className="w-14 h-14 bg-emerald-100 border-2 border-emerald-300 rounded-full flex items-center justify-center text-emerald-700 mx-auto">
                      <CheckCircle2 size={30} className="stroke-[2.5]" />
                    </div>
                    <div>
                      <h4 className="text-base font-black text-slate-950 uppercase tracking-tight">
                        Share Code Ready
                      </h4>
                      <p className="text-[11px] font-bold text-slate-600 mt-1">
                        Send this code to <span className="text-slate-950 font-mono">{generatedData.receiverMaskedPhone}</span> so they can claim ETB {generatedData.amount.toFixed(2)}.
                      </p>
                    </div>

                    <div className="bg-slate-950 rounded-2xl p-4 text-left space-y-2 border border-slate-800">
                      {(() => {
                        const rem = formatRemaining(generatedData.expiresAt);
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[9px] font-black text-emerald-400 uppercase tracking-widest flex items-center gap-1.5">
                              <ShieldCheck size={12} />
                              Claim Code ({SHARE_BALANCE_PREFIX})
                            </p>
                            <span
                              className={cn(
                                'text-[10px] font-mono font-black px-2 py-0.5 rounded-full flex items-center gap-1',
                                rem.expired ? 'bg-rose-600 text-white' : 'bg-amber-400 text-slate-950'
                              )}
                            >
                              <Clock size={10} />
                              {rem.expired ? 'EXPIRED' : `${rem.label} left`}
                            </span>
                          </div>
                        );
                      })()}
                      <p className="text-[11px] font-mono font-bold text-white break-all select-all leading-relaxed">
                        {generatedData.code}
                      </p>
                      <div className="grid grid-cols-2 gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => handleCopy(generatedData.code)}
                          className="bg-white hover:bg-slate-100 text-slate-950 py-2.5 rounded-xl font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                        >
                          {copiedCode === generatedData.code ? <Check size={14} className="text-emerald-700" /> : <Copy size={14} />}
                          {copiedCode === generatedData.code ? 'Copied' : 'Copy Code'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShareCode(generatedData.code, generatedData.amount)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-black text-[11px] uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                        >
                          <Share2 size={14} />
                          Send Code
                        </button>
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-2 text-left text-xs">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-600">Receiver</span>
                        <span className="font-mono font-black text-slate-950">{generatedData.receiverMaskedPhone}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-600">Claimable Amount</span>
                        <span className="font-black text-emerald-700">ETB {generatedData.amount.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-600">Service Fee (5%)</span>
                        <span className="font-bold text-slate-700">ETB {generatedData.fee.toFixed(2)}</span>
                      </div>
                      <div className="border-t border-slate-300 pt-2 flex justify-between">
                        <span className="font-black text-slate-950">Total Deducted</span>
                        <span className="font-black text-rose-700">
                          ETB {(generatedData.amount + generatedData.fee).toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setGeneratedData(null);
                          setReceiverPhone('');
                          setAmountStr('');
                        }}
                        className="bg-slate-200 hover:bg-slate-300 text-slate-950 py-3 rounded-2xl font-black text-xs uppercase tracking-wider"
                      >
                        New Code
                      </button>
                      <button
                        type="button"
                        onClick={onClose}
                        className="bg-slate-950 hover:bg-slate-800 text-white py-3 rounded-2xl font-black text-xs uppercase tracking-wider"
                      >
                        Done
                      </button>
                    </div>
                  </motion.div>
                ) : (
                  <form onSubmit={handleGenerateCode} className="space-y-4">
                    {/* Source Wallet */}
                    <div className="space-y-2 bg-slate-100 p-3.5 rounded-2xl border border-slate-200">
                      <label className="text-[10px] font-black text-slate-700 uppercase tracking-widest pl-1">
                        Source Wallet
                      </label>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSourceWallet('personal');
                            setError(null);
                          }}
                          className={cn(
                            'p-3 rounded-xl border-2 text-left transition-all flex flex-col',
                            sourceWallet === 'personal'
                              ? 'bg-white border-slate-950 text-slate-950 shadow-sm'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          )}
                        >
                          <span className="text-[9px] font-black uppercase tracking-wider">Personal</span>
                          <span className="text-xs font-black mt-1 font-mono text-slate-950">
                            {personalBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSourceWallet('income');
                            setError(null);
                          }}
                          className={cn(
                            'p-3 rounded-xl border-2 text-left transition-all flex flex-col',
                            sourceWallet === 'income'
                              ? 'bg-white border-slate-950 text-slate-950 shadow-sm'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          )}
                        >
                          <span className="text-[9px] font-black uppercase tracking-wider">Income</span>
                          <span className="text-xs font-black mt-1 font-mono text-slate-950">
                            {incomeBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB
                          </span>
                        </button>
                      </div>
                    </div>

                    {error && (
                      <div className="p-3 bg-rose-50 border border-rose-300 rounded-2xl text-[11px] font-bold text-rose-700">
                        {error}
                      </div>
                    )}

                    {/* Receiver Phone */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-700 uppercase tracking-widest">
                        Receiver Phone Number
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          required
                          value={receiverPhone}
                          onChange={(e) => setReceiverPhone(e.target.value)}
                          placeholder="e.g. 0911223344"
                          className="w-full bg-white border-2 border-slate-300 rounded-2xl pl-10 pr-4 py-3 text-xs font-black text-slate-950 placeholder-slate-400 focus:border-slate-950 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          disabled={isSubmitting || !isRegularUser}
                        />
                        <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                      </div>
                      <p className="text-[10px] font-semibold text-slate-600 pl-1">
                        <strong>Regular Users Only:</strong> Only this phone number (JOB1+) can claim it. Code expires in <strong>10 minutes</strong>.
                      </p>
                    </div>

                    {/* Amount */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-700 uppercase tracking-widest">
                        Amount to Share
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          required
                          value={amountStr}
                          onChange={(e) => setAmountStr(e.target.value)}
                          placeholder="0.00"
                          min="1"
                          step="any"
                          className="w-full bg-white border-2 border-slate-300 rounded-2xl pl-10 pr-12 py-3 text-xs font-black text-slate-950 placeholder-slate-400 focus:border-slate-950 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          disabled={isSubmitting || !isRegularUser}
                        />
                        <CreditCard size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-slate-600 text-[10px]">
                          ETB
                        </span>
                      </div>
                    </div>

                    {amount > 0 && (
                      <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-300 space-y-2 text-[11px]">
                        <div className="flex justify-between font-bold">
                          <span className="text-slate-600">Receiver Claims</span>
                          <span className="text-slate-950 font-black">ETB {amount.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between font-bold">
                          <span className="text-slate-600">Service Fee (5%)</span>
                          <span className="text-slate-700">ETB {fee.toFixed(2)}</span>
                        </div>
                        <div className="border-t border-slate-300 pt-2 flex justify-between text-xs font-black">
                          <span className="text-slate-950">Total Deducted</span>
                          <span className={cn(totalDeducted > currentAvailableBalance ? 'text-rose-700' : 'text-emerald-700')}>
                            ETB {totalDeducted.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting || !isRegularUser || amount <= 0 || !receiverPhone.trim()}
                      className="w-full bg-slate-950 hover:bg-slate-800 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest active:scale-[0.98] transition-all disabled:opacity-40 flex items-center justify-center gap-2 shadow-sm"
                    >
                      <Send size={14} className="stroke-[2.5]" />
                      {!isRegularUser
                        ? 'Regular Users Only (JOB1+)'
                        : isSubmitting
                        ? 'Generating Code...'
                        : 'Generate Share Code'}
                    </button>

                    {/* Recent Sent Codes */}
                    {historyState.sentCodes.length > 0 && (
                      <div className="pt-2 space-y-2">
                        <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest flex items-center gap-1.5">
                          <History size={12} />
                          Recent Sent Codes
                        </p>
                        <div className="space-y-2 max-h-40 overflow-y-auto pr-0.5">
                          {historyState.sentCodes.slice(0, 5).map((item) => {
                            const rem = formatRemaining(item.expiresAt, item.createdAt);
                            return (
                              <div
                                key={item.dedupeKey}
                                className={cn(
                                  'border rounded-xl p-2.5 flex items-center justify-between gap-2',
                                  rem.expired ? 'bg-slate-100 border-slate-300 opacity-75' : 'bg-slate-50 border-slate-300'
                                )}
                              >
                                <div className="min-w-0">
                                  <p className="text-[11px] font-black text-slate-950 flex items-center gap-1.5 flex-wrap">
                                    <span>
                                      ETB {item.amount.toFixed(2)} ·{' '}
                                      <span className="font-mono text-slate-700">{item.receiverMaskedPhone}</span>
                                    </span>
                                    <span
                                      className={cn(
                                        'text-[9px] font-mono font-black px-1.5 py-0.5 rounded-full',
                                        rem.expired ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-900'
                                      )}
                                    >
                                      {rem.expired ? 'Expired' : rem.label}
                                    </span>
                                  </p>
                                  <p className="text-[9px] font-mono text-slate-500 truncate">{item.code}</p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={rem.expired}
                                    onClick={() => handleCopy(item.code)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-950 text-white text-[10px] font-bold flex items-center gap-1 disabled:opacity-40"
                                  >
                                    {copiedCode === item.code ? <Check size={11} /> : <Copy size={11} />}
                                    {copiedCode === item.code ? 'Done' : 'Copy'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rem.expired}
                                    onClick={() => handleShareCode(item.code, item.amount)}
                                    className="p-1.5 rounded-lg bg-emerald-700 text-white disabled:opacity-40"
                                    title="Share code"
                                  >
                                    <Share2 size={12} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </form>
                )
              ) : claimedData ? (
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-4 py-4 text-center"
                >
                  <div className="w-16 h-16 bg-emerald-100 border-2 border-emerald-300 rounded-full flex items-center justify-center text-emerald-700 mx-auto">
                    <CheckCircle2 size={32} className="stroke-[2.5]" />
                  </div>
                  <div>
                    <h4 className="text-base font-black text-slate-950 uppercase tracking-tight">
                      Balance Claimed!
                    </h4>
                    <p className="text-xl font-black text-emerald-700 mt-1">
                      +ETB {claimedData.amount.toFixed(2)}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-600 mt-1">
                      Added to your Income Wallet from <span className="font-mono text-slate-950">{claimedData.senderMaskedPhone}</span>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest"
                  >
                    Done
                  </button>
                </motion.div>
              ) : (
                <form onSubmit={handleClaimCode} className="space-y-4">
                  <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-3.5 text-[11px] font-semibold text-emerald-950 leading-relaxed">
                    Paste the <span className="font-mono font-black">{SHARE_BALANCE_PREFIX}...</span> transfer code sent to you. Codes are valid for <strong>10 minutes only</strong>, work for the matching receiver phone number, and can only be claimed once.
                  </div>

                  {error && (
                    <div className="p-3 bg-rose-50 border border-rose-300 rounded-2xl text-[11px] font-bold text-rose-700">
                      {error}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-700 uppercase tracking-widest">
                      Paste Balance Code
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={claimInput}
                      onChange={(e) => setClaimInput(e.target.value)}
                      placeholder={`${SHARE_BALANCE_PREFIX}...`}
                      className="w-full bg-white border-2 border-slate-300 rounded-2xl p-3 text-xs font-mono font-bold text-slate-950 placeholder-slate-400 focus:border-emerald-700 focus:outline-none resize-none disabled:bg-slate-100 disabled:text-slate-400"
                      disabled={isSubmitting || !isRegularUser}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || !isRegularUser || !claimInput.trim()}
                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest active:scale-[0.98] transition-all disabled:opacity-40 flex items-center justify-center gap-2 shadow-sm"
                  >
                    <ShieldCheck size={15} />
                    {!isRegularUser
                      ? 'Regular Users Only (JOB1+)'
                      : isSubmitting
                      ? 'Verifying Code...'
                      : 'Verify & Claim Balance'}
                  </button>

                  {historyState.claimedCodes.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest flex items-center gap-1.5">
                        <History size={12} />
                        Claimed Transfers
                      </p>
                      <div className="space-y-2 max-h-36 overflow-y-auto pr-0.5">
                        {historyState.claimedCodes.slice(0, 5).map((item) => (
                          <div
                            key={item.dedupeKey}
                            className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 flex items-center justify-between"
                          >
                            <div>
                              <p className="text-[11px] font-black text-emerald-900">+ETB {item.amount.toFixed(2)}</p>
                              <p className="text-[9px] font-mono text-slate-600">
                                From {maskInviterPhone(`0${item.senderPhoneKey}`)}
                              </p>
                            </div>
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-700 text-white">
                              Claimed
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
