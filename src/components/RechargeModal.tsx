import { useState, useEffect } from 'react';
import WebApp from '@twa-dev/sdk';
import { motion } from 'motion/react';
import { X, ArrowUpCircle, Check, Loader2, Headset, Copy, Building2, ExternalLink } from 'lucide-react';
import { JOBS } from '../constants';
import { cn } from '../lib/utils';
import { db, auth, getUserDocId } from '../lib/firebase';
import { collection, addDoc, serverTimestamp, doc, updateDoc, setDoc, increment, onSnapshot } from 'firebase/firestore';
import {
  DEFAULT_SYSTEM_CONFIG,
  SystemConfigData,
  appendAuditLog,
  getLocalSystemConfig,
  getUsedCodes,
  markCodeUsed,
  markLedgerCodeUsed,
  saveLocalSystemConfig,
  verifySignedAmountCode,
  verifySignedRejectCode,
  isRejectCodeInput,
} from '../utils/verificationEngine';
import { syncAuditLog, syncUsedCode } from '../utils/offlineSync';

function normalizeTelegramSupportUrl(raw: string | undefined, fallback: string): string {
  const val = String(raw || '').trim();
  if (!val) return fallback;
  if (/^https?:\/\//i.test(val)) return val;
  const handle = val.replace(/^@+/, '').replace(/^t\.me\//i, '').trim();
  if (!handle) return fallback;
  return `https://t.me/${handle}`;
}

interface RechargeModalProps {
  onClose: () => void;
  onRecharge: (amount: number) => void;
  initialAmount?: string;
  t: any;
  onContactSupport?: () => void;
  onOpenHistory?: () => void;
}

export function RechargeModal({ onClose, onRecharge, initialAmount, t, onContactSupport, onOpenHistory }: RechargeModalProps) {
  const [amount, setAmount] = useState(initialAmount || '');
  const [paymentMethod, setPaymentMethod] = useState<'CBE' | 'TELEBIRR'>('CBE');
  const [step, setStep] = useState<'AMOUNT' | 'METHOD' | 'PAY' | 'SUCCESS'>('AMOUNT');
  const [reference, setReference] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [submittedRechargeId, setSubmittedRechargeId] = useState<string | null>(null);
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [sysConfig, setSysConfig] = useState<SystemConfigData>(() => getLocalSystemConfig());
  const [copiedAccId, setCopiedAccId] = useState<string | null>(null);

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
            : [],
          productOrderCosts: {
            ...DEFAULT_SYSTEM_CONFIG.productOrderCosts,
            ...(data.productOrderCosts || {}),
          },
        };
        setSysConfig(merged);
        saveLocalSystemConfig(merged);
      }
    });
    return () => unsub();
  }, []);

  const activeReceivingAccounts = (sysConfig.receivingAccounts || []).filter(
    (acc) => acc && acc.active !== false && String(acc.accountNumber || '').trim().length > 0
  );
  const support1Url = normalizeTelegramSupportUrl(
    sysConfig.telegramSupport1Url,
    'https://t.me/Sunshines_Library_Support1'
  );
  const support2Url = normalizeTelegramSupportUrl(
    sysConfig.telegramSupport2Url,
    'https://t.me/Sunshines_Library_Support2'
  );

  const handleCopyAccount = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {}
      document.body.removeChild(ta);
    }
    setCopiedAccId(id);
    setTimeout(() => setCopiedAccId((prev) => (prev === id ? null : prev)), 1800);
    try {
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch {}
  };

  const handleAmountNext = () => {
    const rechargeAmount = parseFloat(amount);
    if (isNaN(rechargeAmount) || rechargeAmount <= 0) {
      WebApp.HapticFeedback.notificationOccurred('error');
      setInlineNotice({ ok: false, text: 'Please enter a valid amount' });
      return;
    }
    setInlineNotice(null);
    WebApp.HapticFeedback.impactOccurred('medium');
    setStep('METHOD');
  };

  const handleMethodNext = () => {
    if (paymentMethod === 'TELEBIRR') {
      WebApp.HapticFeedback.notificationOccurred('error');
      setInlineNotice({ ok: false, text: 'Telebirr is currently unavailable. Please choose CBE Bank.' });
      return;
    }
    setInlineNotice(null);
    WebApp.HapticFeedback.impactOccurred('medium');
    setStep('PAY');
  };

  const handleConfirm = async () => {
    setInlineNotice(null);
    if (paymentMethod === 'TELEBIRR') {
      setInlineNotice({ ok: false, text: 'Telebirr is currently unavailable. Please use CBE Bank.' });
      return;
    }
    if (!reference.trim()) {
      WebApp.HapticFeedback.notificationOccurred('error');
      setInlineNotice({ ok: false, text: 'FT code is required for CBE transfers' });
      return;
    }

    const uid = getUserDocId();
    if (uid === 'guest') {
      setInlineNotice({ ok: false, text: 'You must be signed in to submit a recharge' });
      return;
    }

    setIsSubmitting(true);
    try {
      const createdRef = await addDoc(collection(db, 'recharges'), {
        amount: parseFloat(amount),
        status: 'pending',
        timestamp: serverTimestamp(),
        userId: uid,
        transactionId: reference.trim().toUpperCase(),
        method: paymentMethod,
      });
      setSubmittedRechargeId(createdRef.id);
      const audit = appendAuditLog({
        userId: uid,
        phone: auth.currentUser?.phoneNumber || uid,
        actionType: 'DEPOSIT_SUBMITTED',
        description: `Submitted deposit request ETB ${amount} via ${paymentMethod} (Ref: ${reference.trim().toUpperCase()}).`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});

      WebApp.HapticFeedback.notificationOccurred('success');
      if (onOpenHistory) {
        onOpenHistory();
      } else {
        setStep('SUCCESS');
      }
    } catch (error) {
      console.error("Recharge submission error:", error);
      setInlineNotice({ ok: false, text: 'Failed to submit recharge. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOfflineNow = async () => {
    const uid = getUserDocId();
    const phone = auth.currentUser?.phoneNumber || uid;
    const numericAmt = parseFloat(amount) || 0;
    const cleanRef = reference.trim().toUpperCase();
    if (isRejectCodeInput(verifyCodeInput)) {
      const rej = verifySignedRejectCode({
        code: verifyCodeInput,
        phone,
        amount: numericAmt,
        ref: cleanRef,
        kind: 'recharge',
        usedCodes: getUsedCodes(),
      });
      if (!rej.valid || !rej.matchedCode) {
        setInlineNotice({ ok: false, text: rej.reason || 'Invalid reject code.' });
        return;
      }
      setVerifyBusy(true);
      try {
        markCodeUsed(rej.matchedCode);
        markLedgerCodeUsed(rej.matchedCode, phone);
        if (submittedRechargeId) {
          await updateDoc(doc(db, 'recharges', submittedRechargeId), {
            status: 'rejected',
            rejectedCode: rej.formattedCode || rej.matchedCode,
            rejectedAt: Date.now(),
          });
        }
        syncUsedCode(rej.matchedCode, phone).catch(() => {});
        const audit = appendAuditLog({
          userId: uid,
          phone,
          actionType: 'DEPOSIT_REJECTED_BY_CODE',
          description: `Deposit rejected with code ${rej.formattedCode || rej.matchedCode} (ETB ${numericAmt}).`,
          actor: 'user',
        });
        syncAuditLog(audit).catch(() => {});
        setInlineNotice({ ok: false, text: 'Deposit rejected by verification code.' });
        setVerifyCodeInput('');
      } catch {
        setInlineNotice({ ok: false, text: 'Could not update deposit record. Try in Recharge Record.' });
      } finally {
        setVerifyBusy(false);
      }
      return;
    }

    const res = verifySignedAmountCode({
      code: verifyCodeInput,
      phone,
      amount: numericAmt,
      ref: cleanRef,
      usedCodes: getUsedCodes(),
    });
    if (!res.valid || !res.matchedCode) {
      setInlineNotice({ ok: false, text: res.reason || 'Invalid verification code.' });
      return;
    }
    setVerifyBusy(true);
    try {
      markCodeUsed(res.matchedCode);
      markLedgerCodeUsed(res.matchedCode, phone);
      if (submittedRechargeId) {
        await updateDoc(doc(db, 'recharges', submittedRechargeId), {
          status: 'approved',
          verifiedCode: res.formattedCode || res.matchedCode,
          verifiedOfflineAt: Date.now(),
        });
      }
      await setDoc(doc(db, 'users', uid), {
        personal: increment(numericAmt),
        totalRecharged: increment(numericAmt),
      }, { merge: true });
      syncUsedCode(res.matchedCode, phone).catch(() => {});
      const audit = appendAuditLog({
        userId: uid,
        phone,
        actionType: 'DEPOSIT_VERIFIED_OFFLINE',
        description: `Verified deposit offline with ${res.formattedCode || res.matchedCode} (+ETB ${numericAmt}).`,
        actor: 'user',
      });
      syncAuditLog(audit).catch(() => {});
      onRecharge(numericAmt);
      setInlineNotice({ ok: true, text: `Verified! ETB ${numericAmt.toLocaleString()} credited to your wallet.` });
      setVerifyCodeInput('');
    } catch {
      setInlineNotice({ ok: false, text: 'Could not finalize verification. Try in Recharge Record.' });
    } finally {
      setVerifyBusy(false);
    }
  };

  const methods = [
    { id: 'TELEBIRR' as const, name: 'Telebirr', color: 'bg-gray-400', icon: 'TB', available: false },
    { id: 'CBE' as const, name: 'CBE Bank', color: 'bg-purple-600', icon: 'CBE', available: true },
  ];

  const currentMethod = methods.find(m => m.id === paymentMethod) || methods[1];

  useEffect(() => {
    if (step === 'AMOUNT' && amount) {
      WebApp.MainButton.setText('Next');
      WebApp.MainButton.show();
      const handler = () => handleAmountNext();
      WebApp.MainButton.onClick(handler);
      return () => {
        WebApp.MainButton.hide();
        WebApp.MainButton.offClick(handler);
      };
    } else if (step === 'METHOD') {
      WebApp.MainButton.setText('Next');
      WebApp.MainButton.show();
      const handler = () => handleMethodNext();
      WebApp.MainButton.onClick(handler);
      return () => {
        WebApp.MainButton.hide();
        WebApp.MainButton.offClick(handler);
      };
    } else if (step === 'PAY') {
      WebApp.MainButton.setText(t('recharge_confirm'));
      WebApp.MainButton.show();
      const handler = () => handleConfirm();
      WebApp.MainButton.onClick(handler);
      return () => {
        WebApp.MainButton.hide();
        WebApp.MainButton.offClick(handler);
      };
    } else if (step === 'SUCCESS') {
      WebApp.MainButton.setText(t('nav_home'));
      WebApp.MainButton.show();
      const handler = () => onClose();
      WebApp.MainButton.onClick(handler);
      return () => {
        WebApp.MainButton.hide();
        WebApp.MainButton.offClick(handler);
      };
    } else {
      WebApp.MainButton.hide();
    }
  }, [step, amount, paymentMethod, t, onClose]);

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div 
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="w-full max-w-md bg-white rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl relative flex flex-col max-h-[95vh] sm:max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-6 text-white relative">
          <button 
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 bg-white/20 rounded-xl">
              <ArrowUpCircle size={24} />
            </div>
            <h2 className="text-xl font-black uppercase tracking-tight italic">{t('recharge_header')}</h2>
          </div>
          <p className="text-blue-100 text-xs font-medium opacity-80 uppercase tracking-widest leading-none">
            {t('recharge_subtitle')}
          </p>
        </div>

        <div className="p-6 space-y-5 flex-1 overflow-y-auto">
          {step !== 'SUCCESS' && (
            <div className="flex items-center justify-between gap-2 pb-1">
              {[
                { id: 'AMOUNT', num: '1', label: 'Amount' },
                { id: 'METHOD', num: '2', label: 'Payment' },
                { id: 'PAY', num: '3', label: 'Upload' },
              ].map((item, idx) => {
                const order = { AMOUNT: 0, METHOD: 1, PAY: 2, SUCCESS: 3 };
                const active = order[step] === idx;
                const done = order[step] > idx;
                return (
                  <div key={item.id} className="flex-1 flex flex-col items-center gap-1.5">
                    <div
                      className={cn(
                        'w-full h-1.5 rounded-full transition-colors',
                        active || done ? 'bg-blue-600' : 'bg-slate-200'
                      )}
                    />
                    <span
                      className={cn(
                        'text-[10px] font-bold uppercase tracking-wider',
                        active ? 'text-blue-600' : done ? 'text-slate-700' : 'text-slate-400'
                      )}
                    >
                      {item.num}. {item.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {step === 'AMOUNT' ? (
            <div key="recharge-step-amount" className="space-y-6">
              {/* Instructions Section */}
              <div className="p-4 rounded-2xl bg-blue-50 border border-blue-100 space-y-2">
                <h3 className="text-[10px] font-black text-blue-600 uppercase tracking-widest flex items-center gap-2">
                  <div className="w-1 h-3 bg-blue-600 rounded-full" />
                  {t('recharge_instruction_title')}
                </h3>
                <ul className="space-y-1">
                  <li className="text-[9px] font-bold text-slate-600 uppercase leading-tight">{t('recharge_instruction_1')}</li>
                  <li className="text-[9px] font-bold text-slate-600 uppercase leading-tight">{t('recharge_instruction_2')}</li>
                  <li className="text-[9px] font-bold text-slate-600 uppercase leading-tight">{t('recharge_instruction_3')}</li>
                  <li className="text-[9px] font-bold text-slate-600 uppercase leading-tight">{t('recharge_instruction_4')}</li>
                  <li className="text-[9px] font-bold text-slate-600 uppercase leading-tight">{t('recharge_instruction_5')}</li>
                </ul>
              </div>

              <div className="space-y-4">
                <div className="text-center pb-1">
                  <p className="text-sm font-black text-blue-600 uppercase tracking-tight italic">
                    {t('recharge_choose_amt')}
                  </p>
                </div>
                
                <div className="space-y-3">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">{t('recharge_select_amt')} (ETB)</label>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {JOBS.filter(j => j.deposit > 0).map((job) => (
                      <button 
                        key={`recharge-job-amt-grid-${job.deposit}`}
                        type="button"
                        onClick={() => {
                          setAmount(job.deposit.toString());
                          setInlineNotice(null);
                        }}
                        className={cn(
                          "py-3 rounded-xl font-black text-[10px] sm:text-xs transition-all border-2 cursor-pointer",
                          amount === job.deposit.toString() 
                            ? "bg-blue-600 text-white border-blue-600 shadow-lg shadow-blue-100" 
                            : "bg-white text-gray-500 border-gray-100 hover:border-blue-200"
                        )}
                      >
                        {job.deposit >= 1000000 ? `${job.deposit/1000000}M` : job.deposit >= 1000 ? `${job.deposit/1000}K` : job.deposit}
                      </button>
                    ))}
                  </div>
                  <div className="relative mt-2">
                    <input 
                      type="number"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        if (inlineNotice) setInlineNotice(null);
                      }}
                      placeholder={t('recharge_custom_amt')}
                      className="w-full bg-white border-2 border-gray-100 rounded-2xl px-4 py-3.5 text-lg font-black italic text-gray-900 focus:border-blue-600 focus:outline-none transition-colors"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-gray-300 italic uppercase text-xs">ETB</span>
                  </div>
                </div>
              </div>

              <button 
                type="button"
                onClick={handleAmountNext}
                className="w-full bg-gray-900 text-white py-4 rounded-2xl font-black text-sm uppercase shadow-xl active:scale-[0.98] transition-all cursor-pointer"
              >
                Next
              </button>
            </div>
          ) : step === 'METHOD' ? (
            <div key="recharge-step-method" className="space-y-6">
              <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">Selected Amount</p>
                  <p className="text-2xl font-black italic text-slate-900">
                    ETB {(parseFloat(amount) || 0).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInlineNotice(null);
                    setStep('AMOUNT');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white border border-blue-200 text-blue-600 text-[11px] font-bold hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                >
                  Change
                </button>
              </div>

              <div className="space-y-3">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">{t('recharge_pmmt_method')}</label>
                <div className="space-y-2.5">
                  {methods.map((method) => (
                    <button 
                      key={`recharge-method-sel-${method.id}`}
                      type="button"
                      disabled={!method.available}
                      onClick={() => {
                        if (method.available) {
                          setPaymentMethod(method.id);
                          setInlineNotice(null);
                        }
                      }}
                      className={cn(
                        "w-full flex items-center justify-between p-4 rounded-2xl border-2 transition-all group",
                        !method.available
                          ? "border-gray-100 bg-gray-50 opacity-65 cursor-not-allowed"
                          : paymentMethod === method.id 
                            ? "border-blue-600 bg-blue-50/50 cursor-pointer" 
                            : "border-gray-100 bg-white hover:border-blue-200 cursor-pointer"
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <div className={cn("w-11 h-11 rounded-xl flex items-center justify-center text-white font-black text-[11px]", method.color)}>
                          {method.icon}
                        </div>
                        <div className="text-left">
                          <span className={cn("font-black uppercase text-sm tracking-tight block", method.available ? "text-gray-900" : "text-gray-400")}>
                            {method.name}
                          </span>
                          <span className={cn("text-[9px] font-bold uppercase tracking-wider", method.available ? "text-emerald-600" : "text-rose-500")}>
                            {method.available ? 'Available' : 'Unavailable'}
                          </span>
                        </div>
                      </div>
                      {method.available ? (
                        <div className={cn(
                          "w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all",
                          paymentMethod === method.id ? "bg-blue-600 border-blue-600" : "border-gray-200"
                        )}>
                          {paymentMethod === method.id && <Check size={14} className="text-white" />}
                        </div>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 border border-rose-100 text-[8px] font-black uppercase tracking-wider">
                          Unavailable
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <button 
                  type="button"
                  onClick={() => {
                    setInlineNotice(null);
                    setStep('AMOUNT');
                  }}
                  className="flex-1 bg-gray-100 text-gray-600 py-4 rounded-2xl font-black text-sm uppercase active:scale-[0.98] transition-all cursor-pointer"
                >
                  {t('recharge_back')}
                </button>
                <button 
                  type="button"
                  onClick={handleMethodNext}
                  className="flex-[2] bg-gray-900 text-white py-4 rounded-2xl font-black text-sm uppercase shadow-xl active:scale-[0.98] transition-all cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          ) : step === 'PAY' ? (
            <div key="recharge-step-pay" className="space-y-6 flex-1 overflow-y-auto">
              <div className="bg-blue-600 border border-blue-400 rounded-2xl p-5 text-center space-y-2 shadow-lg">
                <p className="text-[10px] font-black text-blue-100 uppercase tracking-[0.2em]">{t('recharge_transfer_exactly')}</p>
                <p className="text-3xl font-black italic text-white leading-none">ETB {amount}.00</p>
                <div className="pt-2">
                  <span className="bg-white/20 backdrop-blur-md text-white px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest border border-white/30">
                    {t('recharge_manual_verify')}
                  </span>
                </div>
              </div>

              {/* Step Info */}
              <div className="space-y-4">
                <div className="p-4 bg-amber-50 rounded-2xl border-2 border-amber-200 space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-1.5 h-4 bg-amber-500 rounded-full" />
                    <h3 className="text-[10px] font-black text-amber-900 uppercase tracking-widest">
                      Step 1: Receiving Account ({currentMethod.name})
                    </h3>
                  </div>

                  {activeReceivingAccounts.length > 0 ? (
                    <div className="space-y-2.5">
                      {activeReceivingAccounts.map((acc) => (
                        <div
                          key={acc.id}
                          className="p-3.5 bg-white rounded-xl border border-amber-200/80 shadow-sm space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                              <Building2 size={15} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-black text-slate-900 truncate">{acc.bankName}</p>
                              <p className="text-[10.5px] font-bold text-slate-500 truncate">{acc.accountName}</p>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                            <span className="text-xs font-mono font-black text-slate-900 tracking-wide select-all break-all">
                              {acc.accountNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyAccount(acc.id, acc.accountNumber)}
                              className={cn(
                                'shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider cursor-pointer active:scale-95 transition-all',
                                copiedAccId === acc.id
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-blue-600 hover:bg-blue-700 text-white'
                              )}
                            >
                              {copiedAccId === acc.id ? (
                                <>
                                  <Check size={11} /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={11} /> Copy
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                      <p className="text-[10px] font-semibold text-amber-800 px-1">
                        Transfer the exact amount above, then submit your FT code in Step 2.
                      </p>
                    </div>
                  ) : (
                    <div className="p-3 bg-white rounded-xl border border-amber-100 flex items-start gap-2.5 text-xs text-amber-950 leading-relaxed">
                      <Headset size={18} className="text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-2.5 w-full">
                        <div className="space-y-1">
                          <p className="font-bold">
                            Received account from customer support.
                          </p>
                          <p className="text-[11px] text-amber-800">
                            Please contact Customer Support to receive the official {currentMethod.name} receiving account before making your payment.
                          </p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <a
                            href={support1Url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer active:scale-95 transition-transform"
                          >
                            <Headset size={12} /> Customer Support 1 <ExternalLink size={10} />
                          </a>
                          <a
                            href={support2Url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer active:scale-95 transition-transform"
                          >
                            <Headset size={12} /> Customer Support 2 <ExternalLink size={10} />
                          </a>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-4 bg-white rounded-2xl border-2 border-slate-100 space-y-4">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-1.5 h-4 bg-blue-600 rounded-full" />
                    <h3 className="text-[10px] font-black text-slate-800 uppercase tracking-widest">
                      Step 2: Transaction ID / FT Code
                    </h3>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                      Transaction ID / FT Code (Mandatory)
                    </label>
                    <input 
                      type="text" 
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      placeholder="Enter Transaction ID or FT Code"
                      className="w-full bg-slate-50 border-2 border-gray-100 rounded-2xl px-4 py-3 text-xs font-black text-gray-900 focus:border-blue-600 focus:bg-white focus:outline-none transition-all placeholder:text-gray-300"
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <button 
                  type="button"
                  onClick={() => {
                    setInlineNotice(null);
                    setStep('METHOD');
                  }}
                  className="flex-1 bg-gray-100 text-gray-600 py-4 rounded-2xl font-black text-sm uppercase active:scale-[0.98] transition-all cursor-pointer"
                >
                  {t('recharge_back')}
                </button>
                <button 
                  type="button"
                  onClick={handleConfirm}
                  disabled={isSubmitting}
                  className="flex-[2] bg-blue-600 text-white py-4 rounded-2xl font-black text-sm uppercase shadow-xl shadow-blue-100 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="animate-spin" size={18} />
                      Submitting...
                    </>
                  ) : (
                    t('recharge_confirm')
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div key="recharge-step-success" className="py-6 flex flex-col items-center justify-center text-center space-y-5">
              <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-600">
                <Check size={34} className="stroke-[3]" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl font-black text-gray-900 uppercase">{t('recharge_submitted_title')}</h3>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest px-6">
                  Your recharge request of ETB {amount} is pending verification.
                </p>
              </div>
              <div className="w-full p-4 bg-indigo-50 border border-indigo-200 rounded-2xl text-left space-y-2">
                <p className="text-[10px] font-black text-indigo-800 uppercase tracking-wider">
                  Instant Verification Code
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={verifyCodeInput}
                    onChange={(e) => setVerifyCodeInput(e.target.value.toUpperCase())}
                    placeholder="XXXXX-XXXXX"
                    className="flex-1 px-3 py-2.5 bg-white border border-indigo-200 rounded-xl text-xs font-mono font-bold text-gray-900 uppercase outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={handleVerifyOfflineNow}
                    className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-[11px] font-black uppercase cursor-pointer"
                  >
                    {verifyBusy ? '...' : 'Verify'}
                  </button>
                </div>
                {inlineNotice && (
                  <p className={cn('text-[10px] font-bold', inlineNotice.ok ? 'text-emerald-700' : 'text-rose-600')}>
                    {inlineNotice.text}
                  </p>
                )}
              </div>
              <button 
                type="button"
                onClick={onClose}
                className="w-full bg-gray-900 text-white py-4 rounded-2xl font-black text-sm uppercase shadow-xl active:scale-[0.98] transition-all cursor-pointer"
              >
                {t('nav_home')}
              </button>
            </div>
          )}
          
          {inlineNotice && step !== 'SUCCESS' && (
            <div className={cn('p-2.5 rounded-xl text-[11px] font-bold text-center', inlineNotice.ok ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200')}>
              {inlineNotice.text}
            </div>
          )}

          <p className="text-[9px] text-center text-gray-400 font-bold uppercase tracking-widest leading-relaxed">
            {t('recharge_footer_hint')}
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}
