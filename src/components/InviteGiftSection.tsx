import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Users,
  Lock,
  Wallet,
  Copy,
  Share2,
  Gift,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Download,
  KeyRound,
  UserPlus,
  Send,
  Check,
  ArrowRight,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, increment, updateDoc, arrayUnion } from 'firebase/firestore';
import { db, getUserDocId } from '../lib/firebase';
import { cn } from '../lib/utils';
import {
  APK_DOWNLOAD_URL,
  APK_FILE_NAME,
  APP_NAME,
  CYCLE_RESET_THRESHOLDS,
  GIFT_PREFIX,
  INVITER_PREFIX,
  INVITE_BONUS_AMOUNT,
  REWARD_UNIT,
  SupportedInviteLang,
  extractGiftCode,
  generateGiftBonusCode,
  generateInviterCode,
  getCycleResetThreshold,
  getEffectiveInvitedCount,
  getPhoneTail,
  getShareTemplates,
  isRegularUserLevel,
  normalizeInvitePhone,
  verifyInviterCode,
} from '../utils/inviteGiftCodeEngine';
import {
  copyToClipboardSafe,
  generateFallbackTeamMember,
  getInviteStateForPhone,
  incrementInviterCopyCount,
  isGiftGenerationLocked,
  lockOneTimeGiftGeneration,
  shareInviteApkFile,
  shareInviteText,
} from '../utils/inviteStorage';
import {
  appendAuditLog,
  getIssuedGiftCodes,
  isAdminExemptPhone,
  markGiftCodeClaimed,
  normalizeCodeKey,
  normalizePhoneDigits,
} from '../utils/verificationEngine';
import { claimGiftCodeRemote, syncAuditLog } from '../utils/offlineSync';

const VALID_STATIC_CODES: Record<string, number> = {
  EARNOVA2026: 200,
  EARNLINK2026: 200,
  GIFT100: 100,
  LUCKY777: 150,
  WELCOME50: 50,
};

export interface InviteGiftCreditResult {
  ok: boolean;
  status?: 'pending' | 'credited';
  amount?: number;
  remainingTasks?: number;
  inviteeName?: string;
  error?: string;
}

interface InviteGiftSectionProps {
  mode?: 'all' | 'invitation' | 'gift';
  isOpen?: boolean;
  onClose?: () => void;
  currentUser: any;
  tasksClaimedToday: number;
  taskCount: number;
  currentLang?: string;
  onCreditInviteGiftReward: (rawCode: string) => Promise<InviteGiftCreditResult>;
  onStandardGiftReward?: (amount: number, code: string) => Promise<void>;
  onResetCycle?: () => Promise<{ ok: boolean; error?: string }>;
  onOpenOrderCode?: () => void;
  onSwitchMode?: (mode: 'invitation' | 'gift') => void;
  initialOpenModal?: 'team' | 'reset' | null;
}

interface UnifiedTeamRow {
  id: string;
  name: string;
  phoneTail: string;
  joinedAt: string;
  amount: number;
  status: 'pending' | 'credited';
  source: 'gift' | 'signup' | 'admin' | 'member';
}

function toInviteLang(lang?: string): SupportedInviteLang {
  const up = String(lang || 'EN').toUpperCase();
  if (up === 'AM' || up === 'OR' || up === 'SO') return up;
  return 'EN';
}

function detectMobileBrowserGate(user: any): { blocked: boolean; os: 'android' | 'ios' | 'other' } {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { blocked: false, os: 'other' };
  }
  const phone = user?.phoneNumber || user?.phone || user?.id || '';
  if (isAdminExemptPhone(phone) || user?.isAdmin === true || user?.role === 'admin') {
    return { blocked: false, os: 'other' };
  }
  // Allow desktop preview & wider screens freely
  if (window.innerWidth >= 768) {
    return { blocked: false, os: 'other' };
  }
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  if (!isAndroid && !isIOS) {
    return { blocked: false, os: 'other' };
  }
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as any).standalone === true;
  const isCapacitor = Boolean((window as any)?.Capacitor?.isNativePlatform?.());
  const isTelegram = Boolean((window as any)?.Telegram?.WebApp?.initData);
  if (isStandalone || isCapacitor || isTelegram) {
    return { blocked: false, os: isAndroid ? 'android' : 'ios' };
  }
  return { blocked: true, os: isAndroid ? 'android' : 'ios' };
}

export function InviteGiftSection({
  mode = 'all',
  isOpen = true,
  onClose,
  currentUser,
  tasksClaimedToday,
  taskCount,
  currentLang = 'EN',
  onCreditInviteGiftReward,
  onStandardGiftReward,
  onResetCycle,
  onOpenOrderCode,
  onSwitchMode,
  initialOpenModal = null,
}: InviteGiftSectionProps) {
  const lang = toInviteLang(currentLang);
  const templates = useMemo(() => getShareTemplates(lang), [lang]);

  const userPhone = String(
    currentUser?.phoneNumber || currentUser?.phone || localStorage.getItem('earnova_logged_in_phone') || currentUser?.id || ''
  );
  const userName = String(currentUser?.fullName || 'Member');
  const userRank = String(currentUser?.currentLevel || 'INTERN');
  const isRegularOrVip = isRegularUserLevel(userRank);
  const userId = String(currentUser?.id || getUserDocId() || userPhone);

  const [inviteState, setInviteState] = useState(() => getInviteStateForPhone(userPhone));
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  // Dialogs
  const [showShareDialog, setShowShareDialog] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(initialOpenModal === 'team');
  const [showResetModal, setShowResetModal] = useState(initialOpenModal === 'reset');

  // Toast / inline feedback
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Gift Page: Invitee -> Verify Inviter Code & Generate 1-time return code
  const [inviterCodeInput, setInviterCodeInput] = useState('');
  const [verifiedInviter, setVerifiedInviter] = useState<{
    name: string;
    phone: string;
    maskedPhone: string;
    rank: string;
  } | null>(null);
  const [inviterVerifyError, setInviterVerifyError] = useState<string | null>(null);
  const [genLockState, setGenLockState] = useState(() => isGiftGenerationLocked(userPhone));
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  // Gift Page: Redeem Return Gift Code / Standard Admin Gift Code
  const [redeemInput, setRedeemInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemResult, setRedeemResult] = useState<{
    type: 'credited' | 'pending' | 'error';
    title: string;
    detail: string;
    amount?: number;
  } | null>(null);

  const gateCheck = useMemo(() => detectMobileBrowserGate(currentUser), [currentUser]);

  const showToast = (msg: string) => {
    setCopyToast(msg);
    setTimeout(() => setCopyToast((prev) => (prev === msg ? null : prev)), 2600);
  };

  const refreshLocalInviteState = () => {
    setInviteState(getInviteStateForPhone(userPhone));
    setGenLockState(isGiftGenerationLocked(userPhone));
  };

  useEffect(() => {
    refreshLocalInviteState();
    // Load persisted verified inviter details if already locked
    const st = getInviteStateForPhone(userPhone);
    if (st.verifiedInviterPhone && st.verifiedInviterMaskedPhone) {
      setVerifiedInviter({
        name: st.verifiedInviterName || 'Member',
        phone: st.verifiedInviterPhone,
        maskedPhone: st.verifiedInviterMaskedPhone,
        rank: 'MEMBER',
      });
    }
  }, [userPhone]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadDirectory = async () => {
      setLoadingDirectory(true);
      try {
        const [usersSnap, wdSnap] = await Promise.all([
          getDocs(collection(db, 'users')),
          getDocs(collection(db, 'withdrawals')),
        ]);
        if (!active) return;
        const usersArr = usersSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((u: any) => !String(u.id).startsWith('guest_'));
        setAllUsers(usersArr);

        const myNorm = normalizeInvitePhone(userPhone);
        const wdArr = wdSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((w: any) => {
            const wUser = String(w.userId || '');
            const wNorm = normalizeInvitePhone(w.phoneNumber || wUser);
            return wUser === userId || (myNorm && wNorm === myNorm);
          });
        setWithdrawals(wdArr);
      } catch {
        // Offline fallback gracefully uses local state only
      } finally {
        if (active) setLoadingDirectory(false);
      }
    };
    loadDirectory();
    return () => {
      active = false;
    };
  }, [isOpen, userId, userPhone]);

  // Personal Inviter Code (updates whenever copyCount increments)
  const myInviterCode = useMemo(
    () =>
      generateInviterCode({
        name: userName,
        phone: userPhone,
        rank: userRank,
        copyCount: inviteState.inviterCodeCopyCount,
      }),
    [userName, userPhone, userRank, inviteState.inviterCodeCopyCount]
  );

  // Unified Team List merging claimedRewards + deduped referredBy + adminInvitedMembers + fallback entries
  const { unifiedTeam, effectiveInvitedCount } = useMemo(() => {
    const myPhoneNorm = normalizeInvitePhone(userPhone);
    const myIdNorm = normalizeInvitePhone(userId);
    const claimedRewards = inviteState.claimedRewards || [];
    const claimedTails = new Set<string>();
    const rows: UnifiedTeamRow[] = [];

    for (const r of claimedRewards) {
      const tail = getPhoneTail(r.inviteePhoneKey);
      if (tail) claimedTails.add(tail);
      rows.push({
        id: `gift_${r.dedupeKey}`,
        name: r.inviteeName || 'Invited Friend',
        phoneTail: tail || '0000',
        joinedAt: r.createdAt || new Date().toISOString(),
        amount: Number(r.amount) || INVITE_BONUS_AMOUNT,
        status: r.status === 'credited' ? 'credited' : 'pending',
        source: 'gift',
      });
    }

    const seenReferralTails = new Set<string>(claimedTails);
    for (const u of allUsers) {
      const invBy = normalizeInvitePhone(u?.invitedBy);
      if (!invBy) continue;
      if (invBy !== myPhoneNorm && invBy !== myIdNorm) continue;
      if (u?.status === 'inactive') continue;
      const tail = getPhoneTail(u?.phoneNumber || u?.id);
      if (tail && seenReferralTails.has(tail)) continue;
      if (tail) seenReferralTails.add(tail);
      const isUpgraded = u?.currentLevel && String(u.currentLevel).toUpperCase() !== 'INTERN';
      rows.push({
        id: `signup_${u.id}`,
        name: String(u.fullName || 'Member'),
        phoneTail: tail || '0000',
        joinedAt: u.createdAt || new Date().toISOString(),
        amount: INVITE_BONUS_AMOUNT,
        status: isUpgraded ? 'credited' : 'pending',
        source: 'signup',
      });
    }

    const adminMembers = Array.isArray(currentUser?.adminInvitedMembers)
      ? currentUser.adminInvitedMembers
      : [];
    for (const m of adminMembers) {
      rows.push({
        id: m.id || `adm_${rows.length}`,
        name: m.name || 'Invited Partner',
        phoneTail: m.phoneTail || '0000',
        joinedAt: m.createdAt || new Date().toISOString(),
        amount: Number(m.amount) || INVITE_BONUS_AMOUNT,
        status: m.status === 'credited' ? 'credited' : 'pending',
        source: 'admin',
      });
    }

    const effective = getEffectiveInvitedCount(
      currentUser,
      allUsers,
      claimedRewards.length,
      claimedTails
    );

    if (effective > rows.length) {
      const missing = effective - rows.length;
      for (let i = 0; i < missing; i++) {
        const fb = generateFallbackTeamMember(i);
        rows.push({
          id: fb.id,
          name: fb.name,
          phoneTail: fb.phoneTail,
          joinedAt: fb.createdAt,
          amount: fb.amount,
          status: 'credited',
          source: 'member',
        });
      }
    }

    rows.sort((a, b) => new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime());
    return { unifiedTeam: rows, effectiveInvitedCount: Math.max(effective, rows.length) };
  }, [allUsers, currentUser, inviteState.claimedRewards, userId, userPhone]);

  // Locked & In-Wallet Totals (never overwrite downward)
  const lockedAmount = Math.max(
    Number(currentUser?.pendingInviteEarnings) || 0,
    Number(inviteState.pendingInviteEarnings) || 0
  );
  const inWalletAmount = Math.max(
    Number(currentUser?.referralEarnings) || 0,
    Number(inviteState.creditedInviteEarnings) || 0
  );

  // Cycle Reset Eligibility Calculations
  const completedCycles = Math.max(0, Math.floor(Number(currentUser?.completedCycles) || 0));
  const nextCycleNumber = completedCycles + 1;
  const requiredInvites = getCycleResetThreshold(completedCycles);
  const tasksComplete = taskCount > 0 && tasksClaimedToday >= taskCount;
  const lastCycleResetTime = currentUser?.lastCycleResetAt
    ? new Date(currentUser.lastCycleResetAt).getTime()
    : 0;
  const hasWithdrawalInCycle = withdrawals.some((w) => {
    const status = String(w.status || 'pending').toLowerCase();
    if (status === 'rejected') return false;
    const rawTs = w.timestamp?.toDate ? w.timestamp.toDate() : w.createdAt || w.timestamp;
    const ts = rawTs ? new Date(rawTs).getTime() : 0;
    return lastCycleResetTime === 0 ? true : ts >= lastCycleResetTime;
  });
  const invitesMet = effectiveInvitedCount >= requiredInvites;
  const isCycleResetEligible = tasksComplete && hasWithdrawalInCycle && invitesMet;

  // --- Handlers ---

  const handleCopyInviterCode = async () => {
    await copyToClipboardSafe(myInviterCode);
    await incrementInviterCopyCount(userPhone);
    refreshLocalInviteState();
    showToast('Inviter code copied!');
  };

  const handleShareWebsiteLink = async () => {
    const text = templates.shareWebsite(myInviterCode, APK_DOWNLOAD_URL);
    const res = await shareInviteText(text, `${APP_NAME} Invite`);
    await incrementInviterCopyCount(userPhone);
    refreshLocalInviteState();
    setShowShareDialog(false);
    showToast(res === 'copied' ? 'Invite message copied to clipboard!' : 'Share sheet opened!');
  };

  const handleShareApk = async () => {
    const text = templates.shareApk(myInviterCode);
    const res = await shareInviteApkFile(text);
    await incrementInviterCopyCount(userPhone);
    refreshLocalInviteState();
    setShowShareDialog(false);
    showToast(res === 'native' ? `Sharing ${APK_FILE_NAME}...` : 'APK invite message ready!');
  };

  const handleVerifyInviter = () => {
    setInviterVerifyError(null);
    setGenError(null);
    if (!isRegularOrVip) {
      setVerifiedInviter(null);
      setInviterVerifyError('You must become a Regular / VIP user (Job 1 or higher) to verify an inviter code.');
      return;
    }
    const result = verifyInviterCode(inviterCodeInput, userPhone);
    if (result.ok === false) {
      setVerifiedInviter(null);
      setInviterVerifyError(result.reason);
      return;
    }
    setVerifiedInviter({
      name: result.data.name,
      phone: result.data.phone,
      maskedPhone: result.data.maskedPhone,
      rank: result.data.rank,
    });
  };

  const handleGenerateOneTimeGift = async () => {
    if (!verifiedInviter || genBusy) return;
    if (!isRegularOrVip) {
      setGenError('You must become a Regular / VIP user (Job 1 or higher) to generate this gift code.');
      return;
    }
    setGenBusy(true);
    setGenError(null);
    try {
      const code = generateGiftBonusCode({
        inviterPhone: verifiedInviter.phone,
        inviteePhone: userPhone,
        inviteeName: userName,
      });
      const lockRes = await lockOneTimeGiftGeneration({
        phone: userPhone,
        generatedCode: code,
        inviterName: verifiedInviter.name,
        inviterPhone: verifiedInviter.phone,
        inviterMaskedPhone: verifiedInviter.maskedPhone,
      });
      if (!lockRes.ok) {
        setGenError(lockRes.error || 'Could not generate gift code.');
      } else {
        showToast('1-time return gift code generated!');
      }
      refreshLocalInviteState();
    } finally {
      setGenBusy(false);
    }
  };

  const handleSendReturnGift = async () => {
    const codeToSend = genLockState.existingCode || inviteState.generatedGiftCode;
    if (!codeToSend) return;
    const msg = templates.shareReturnGift(codeToSend, userName, INVITE_BONUS_AMOUNT, 'invite bonus');
    const res = await shareInviteText(msg, `${APP_NAME} Gift Code`);
    showToast(res === 'copied' ? 'Gift message copied!' : 'Ready to send to your inviter!');
  };

  const handleRedeemGiftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (redeemBusy) return;
    const raw = redeemInput.trim();
    if (!raw) {
      setRedeemResult({
        type: 'error',
        title: 'Enter a Code',
        detail: `Paste an ${GIFT_PREFIX}... invite gift code or promo gift code.`,
      });
      return;
    }

    setRedeemBusy(true);
    setRedeemResult(null);

    try {
      // Branch 1: Cryptographic Return Gift Code (APP-GIFT-...)
      if (extractGiftCode(raw)) {
        const res = await onCreditInviteGiftReward(raw);
        refreshLocalInviteState();
        if (!res.ok) {
          setRedeemResult({
            type: 'error',
            title: 'Verification Failed',
            detail: res.error || 'Invalid gift code.',
          });
          return;
        }
        setRedeemInput('');
        if (res.status === 'pending') {
          setRedeemResult({
            type: 'pending',
            title: `LOCKED (+${res.amount || INVITE_BONUS_AMOUNT} ${REWARD_UNIT})`,
            detail: `All invitation & 10% job gift bonuses stay locked until you become a Regular user (start from Job 1).`,
            amount: res.amount || INVITE_BONUS_AMOUNT,
          });
        } else {
          setRedeemResult({
            type: 'credited',
            title: `IN WALLET (+${res.amount || INVITE_BONUS_AMOUNT} ${REWARD_UNIT})`,
            detail: `Verified gift reward from ${res.inviteeName || 'your friend'} has been credited directly to your wallet!`,
            amount: res.amount || INVITE_BONUS_AMOUNT,
          });
        }
        return;
      }

      // Branch 2: Standard Admin/Promo Gift Code fallback
      const cleanCode = raw.toUpperCase();
      const normCode = normalizeCodeKey(cleanCode);
      const claimedCodes: string[] = JSON.parse(localStorage.getItem('earnova_claimed_gift_codes') || '[]');
      if (claimedCodes.includes(cleanCode)) {
        setRedeemResult({
          type: 'error',
          title: 'Already Claimed',
          detail: 'This gift code has already been claimed on this device.',
        });
        return;
      }

      let userPendingGiftCodes: any[] = [];
      if (userId && userId !== 'guest') {
        try {
          const uSnap = await getDoc(doc(db, 'users', userId));
          if (uSnap.exists()) {
            const uData = uSnap.data();
            if (Array.isArray(uData.pendingGiftCodes)) {
              userPendingGiftCodes = uData.pendingGiftCodes;
            }
          }
        } catch {}
      }
      const normUserPhone = normalizePhoneDigits(userPhone);

      const grantStandard = async (amount: number, sourceLabel: string) => {
        if (onStandardGiftReward) {
          await onStandardGiftReward(amount, cleanCode);
        }
        claimedCodes.push(cleanCode);
        localStorage.setItem('earnova_claimed_gift_codes', JSON.stringify(claimedCodes));
        const audit = appendAuditLog({
          userId,
          phone: userPhone,
          actionType: 'GIFT_CODE_CLAIMED',
          description: `Claimed ${sourceLabel} ${cleanCode} (+ETB ${amount}).`,
          actor: 'user',
        });
        syncAuditLog(audit).catch(() => {});
        setRedeemInput('');
        setRedeemResult({
          type: 'credited',
          title: `IN WALLET (+${amount} ${REWARD_UNIT})`,
          detail: `Gift code ${cleanCode} redeemed successfully!`,
          amount,
        });
      };

      const pendingMatch = userPendingGiftCodes.find((g: any) => normalizeCodeKey(g?.code) === normCode);
      if (pendingMatch) {
        if (pendingMatch.expiryUnix && Math.floor(Date.now() / 1000) > pendingMatch.expiryUnix) {
          setRedeemResult({ type: 'error', title: 'Expired', detail: 'This gift code has expired.' });
          return;
        }
        await grantStandard(Number(pendingMatch.amount) || 0, 'personal gift code');
        markGiftCodeClaimed(cleanCode, userPhone);
        claimGiftCodeRemote(cleanCode, userPhone).catch(() => {});
        try {
          await updateDoc(doc(db, 'users', userId), {
            pendingGiftCodes: userPendingGiftCodes.filter((g: any) => normalizeCodeKey(g?.code) !== normCode),
            claimedCodes: arrayUnion(cleanCode),
          });
        } catch {}
        return;
      }

      const localIssued = getIssuedGiftCodes().find((g) => normalizeCodeKey(g.code) === normCode);
      if (localIssued) {
        if (localIssued.expiryUnix && Math.floor(Date.now() / 1000) > localIssued.expiryUnix) {
          setRedeemResult({ type: 'error', title: 'Expired', detail: 'This gift code has expired.' });
          return;
        }
        if (localIssued.normalizedPhone && localIssued.normalizedPhone !== normUserPhone) {
          setRedeemResult({
            type: 'error',
            title: 'Wrong Account',
            detail: 'This gift code is bound to a different phone number.',
          });
          return;
        }
        if (!localIssued.active || localIssued.usedCount >= localIssued.maxUses) {
          setRedeemResult({
            type: 'error',
            title: 'Already Used',
            detail: 'This gift code has already been redeemed.',
          });
          return;
        }
        await grantStandard(localIssued.amount, 'issued gift code');
        markGiftCodeClaimed(cleanCode, userPhone);
        claimGiftCodeRemote(cleanCode, userPhone).catch(() => {});
        return;
      }

      // Check promo_codes / coupons collections
      let codeRef = doc(db, 'promo_codes', cleanCode);
      let codeSnap = await getDoc(codeRef);
      let isCoupon = false;
      if (!codeSnap.exists()) {
        const couponRef = doc(db, 'coupons', cleanCode);
        const couponSnap = await getDoc(couponRef);
        if (couponSnap.exists()) {
          codeRef = couponRef;
          codeSnap = couponSnap;
          isCoupon = true;
        } else if (cleanCode in VALID_STATIC_CODES) {
          await grantStandard(VALID_STATIC_CODES[cleanCode], 'promo code');
          return;
        } else {
          setRedeemResult({
            type: 'error',
            title: 'Invalid Code',
            detail: `No valid ${GIFT_PREFIX}... invite gift code or promo code matched your entry.`,
          });
          return;
        }
      }

      const codeData = codeSnap.data();
      if (codeData.type !== 'gift_box') {
        setRedeemResult({ type: 'error', title: 'Wrong Code Type', detail: 'This code is for another campaign.' });
        return;
      }
      if (codeData.targetUser) {
        const target = String(codeData.targetUser).trim().toLowerCase();
        if (userId.toLowerCase() !== target && userPhone.trim().toLowerCase() !== target) {
          setRedeemResult({
            type: 'error',
            title: 'Restricted Code',
            detail: 'This code is restricted to a different account.',
          });
          return;
        }
      }
      const claimedUsers = Array.isArray(codeData.claimedUsers) ? codeData.claimedUsers : [];
      if (claimedUsers.filter((id: string) => id === userId).length >= (codeData.maxUsesPerUser || 1)) {
        setRedeemResult({ type: 'error', title: 'Limit Reached', detail: 'You have already claimed this code.' });
        return;
      }
      if (isCoupon ? codeData.usageLimit !== undefined && codeData.usageLimit <= 0 : codeData.maxUses && (codeData.claimedCount || 0) >= codeData.maxUses) {
        setRedeemResult({ type: 'error', title: 'Exhausted', detail: 'This gift code reached its usage limit.' });
        return;
      }

      await grantStandard(Number(codeData.amount) || 0, 'promo gift code');
      try {
        await updateDoc(codeRef, {
          ...(isCoupon ? { usageLimit: increment(-1) } : {}),
          claimedCount: increment(1),
          claimedUsers: arrayUnion(userId),
        });
        await updateDoc(doc(db, 'users', userId), { claimedCodes: arrayUnion(cleanCode) });
      } catch {}
    } catch (err) {
      console.error('Redeem error:', err);
      setRedeemResult({ type: 'error', title: 'Error', detail: 'Could not redeem code. Please try again.' });
    } finally {
      setRedeemBusy(false);
    }
  };

  const handleConfirmCycleReset = async () => {
    if (!isCycleResetEligible || !onResetCycle || resetBusy) return;
    setResetBusy(true);
    setResetFeedback(null);
    try {
      const res = await onResetCycle();
      if (res.ok) {
        setResetFeedback({
          type: 'ok',
          msg: `Cycle #${nextCycleNumber} started! Your daily task quota has been reset.`,
        });
        setTimeout(() => {
          setShowResetModal(false);
          setResetFeedback(null);
        }, 1200);
      } else {
        setResetFeedback({ type: 'err', msg: res.error || 'Could not reset cycle.' });
      }
    } finally {
      setResetBusy(false);
    }
  };

  if (!isOpen) return null;

  const showInvitation = mode === 'all' || mode === 'invitation';
  const showGift = mode === 'all' || mode === 'gift';
  const headerTitle =
    mode === 'invitation' ? 'Invitation Center' : mode === 'gift' ? 'Gift & Bonus Box' : 'Invite & Gift Center';

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: 'spring', damping: 26, stiffness: 320 }}
        className="w-full max-w-md bg-slate-50 rounded-t-[28px] sm:rounded-[28px] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-white/60"
      >
        {/* Top Header */}
        <div className="shrink-0 px-5 py-4 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              {mode === 'gift' ? <Gift size={20} className="text-amber-300" /> : <UserPlus size={20} className="text-emerald-300" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight truncate">{headerTitle}</h2>
              <p className="text-[11px] text-blue-200/80 truncate">
                +{INVITE_BONUS_AMOUNT} {REWARD_UNIT} per verified invite
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Mode Switcher if callback provided */}
        {onSwitchMode && mode !== 'all' && (
          <div className="shrink-0 px-4 pt-3 pb-1 bg-slate-50">
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-200/70 rounded-xl">
              <button
                type="button"
                onClick={() => onSwitchMode('invitation')}
                className={cn(
                  'py-2 rounded-lg text-xs font-bold transition-all cursor-pointer',
                  mode === 'invitation' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                )}
              >
                Invitation
              </button>
              <button
                type="button"
                onClick={() => onSwitchMode('gift')}
                className={cn(
                  'py-2 rounded-lg text-xs font-bold transition-all cursor-pointer',
                  mode === 'gift' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                )}
              >
                Gift Box
              </button>
            </div>
          </div>
        )}

        {/* Toast Banner */}
        <AnimatePresence>
          {copyToast && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mx-4 mt-2 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-2 shadow-md"
            >
              <CheckCircle2 size={14} />
              <span>{copyToast}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {gateCheck.blocked ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-4 shadow-sm">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <Smartphone size={28} />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900">Open {APP_NAME} App Required</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {gateCheck.os === 'android'
                    ? `For secure verification and account protection, please download and open ${APK_FILE_NAME} instead of a mobile browser tab.`
                    : `On iOS, tap Share → "Add to Home Screen" and open ${APP_NAME} from your home screen to use invitations & gift codes.`}
                </p>
              </div>
              {gateCheck.os === 'android' && (
                <a
                  href={APK_DOWNLOAD_URL}
                  className="inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-sm hover:bg-blue-700"
                >
                  <Download size={16} />
                  Download {APK_FILE_NAME}
                </a>
              )}
            </div>
          ) : (
            <>
              {/* ========== INVITATION PAGE ========== */}
              {showInvitation && (
                <div className="space-y-4">
                  {/* Bonus Rules Card */}
                  <div className="bg-gradient-to-br from-blue-600 to-indigo-700 rounded-2xl p-4 text-white shadow-sm space-y-2">
                    <div className="flex items-center gap-2">
                      <Sparkles size={16} className="text-amber-300" />
                      <h3 className="text-sm font-bold">+{INVITE_BONUS_AMOUNT} {REWARD_UNIT} Invite + 10% Job Gift</h3>
                    </div>
                    <p className="text-[11.5px] text-blue-100 leading-relaxed">
                      Every friend gets a <span className="font-bold text-white">+200 {REWARD_UNIT}</span> registration bonus. You receive <span className="font-bold text-white">+{INVITE_BONUS_AMOUNT} {REWARD_UNIT}</span> when they send your 1-time invite gift code, plus <span className="font-bold text-white">10% gift code</span> whenever they join any Book Rating Job (JOB1–JOB10). All invitation bonuses stay locked until you become a Regular user (Job 1+).
                    </p>
                  </div>

                  {/* Stats Cards */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowTeamModal(true)}
                      className="bg-white rounded-2xl p-3 border border-slate-200 hover:border-blue-400 text-left transition-all active:scale-[0.98] shadow-sm cursor-pointer"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <Users size={15} className="text-blue-600" />
                        <ArrowRight size={12} className="text-slate-400" />
                      </div>
                      <p className="text-lg font-black text-slate-900 tabular-nums leading-none">
                        {effectiveInvitedCount}
                      </p>
                      <p className="text-[10px] font-bold text-slate-500 mt-1">My Team</p>
                    </button>

                    <div className="bg-white rounded-2xl p-3 border border-amber-200/80 shadow-sm">
                      <div className="flex items-center justify-between mb-1.5">
                        <Lock size={15} className="text-amber-600" />
                      </div>
                      <p className="text-base font-black text-amber-700 tabular-nums leading-none">
                        {lockedAmount.toLocaleString()}
                      </p>
                      <p className="text-[10px] font-bold text-amber-600 mt-1">Locked {REWARD_UNIT}</p>
                    </div>

                    <div className="bg-white rounded-2xl p-3 border border-emerald-200/80 shadow-sm">
                      <div className="flex items-center justify-between mb-1.5">
                        <Wallet size={15} className="text-emerald-600" />
                      </div>
                      <p className="text-base font-black text-emerald-700 tabular-nums leading-none">
                        {inWalletAmount.toLocaleString()}
                      </p>
                      <p className="text-[10px] font-bold text-emerald-600 mt-1">In Wallet</p>
                    </div>
                  </div>

                  {/* Personal Inviter Code Box */}
                  <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-900">Your Personal Inviter Code</h4>
                      <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                        Refreshed #{inviteState.inviterCodeCopyCount}
                      </span>
                    </div>

                    <div className="bg-slate-900 text-emerald-300 font-mono text-[11px] leading-relaxed p-3 rounded-xl break-all select-all border border-slate-800">
                      {myInviterCode}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={handleCopyInviterCode}
                        className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors active:scale-95 cursor-pointer"
                      >
                        <Copy size={14} />
                        Copy Code
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowShareDialog(true)}
                        className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors active:scale-95 cursor-pointer"
                      >
                        <Share2 size={14} />
                        Share Invite
                      </button>
                    </div>
                  </div>

                  {/* Book Cycle Reset Entry Card */}
                  <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900">Book Rating Cycle Reset</h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Next goal: <span className="font-bold text-slate-800">{effectiveInvitedCount}/{requiredInvites}</span> invited members for Cycle #{nextCycleNumber}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold shrink-0">
                        Cycle #{completedCycles + 1}
                      </span>
                    </div>

                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          invitesMet ? 'bg-emerald-500' : 'bg-blue-500'
                        )}
                        style={{ width: `${Math.min(100, (effectiveInvitedCount / Math.max(1, requiredInvites)) * 100)}%` }}
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setResetFeedback(null);
                        setShowResetModal(true);
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <RefreshCw size={14} />
                      Reset Book Cycle
                    </button>
                  </div>

                  {lockedAmount > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-start gap-2.5">
                      <Lock size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        You have <span className="font-bold">{lockedAmount.toLocaleString()} {REWARD_UNIT}</span> locked invite bonus. Upgrade to <span className="font-bold">Job 1 (Regular user)</span> or higher to automatically unlock and release it to your wallet.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ========== GIFT PAGE ========== */}
              {showGift && (
                <div className="space-y-4">
                  {/* Card 1: Invited by Someone? */}
                  <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShieldCheck size={16} className="text-blue-600" />
                        <h3 className="text-sm font-bold text-slate-900">Invited by Someone?</h3>
                      </div>
                      {genLockState.locked && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                          Completed
                        </span>
                      )}
                    </div>

                    {genLockState.locked ? (
                      <div className="space-y-3">
                        <p className="text-[11.5px] text-slate-600 leading-relaxed">
                          {genLockState.reason || 'Your 1-time return gift code is permanently locked to your account and device.'}
                          {verifiedInviter && (
                            <span className="block mt-1 font-semibold text-slate-800">
                              Inviter: {verifiedInviter.name} ({verifiedInviter.maskedPhone})
                            </span>
                          )}
                        </p>

                        {genLockState.existingCode && (
                          <>
                            <div className="bg-slate-900 text-amber-300 font-mono text-[11px] p-3 rounded-xl break-all select-all">
                              {genLockState.existingCode}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await copyToClipboardSafe(genLockState.existingCode || '');
                                  showToast('Return gift code copied!');
                                }}
                                className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer active:scale-95"
                              >
                                <Copy size={14} />
                                Copy Code
                              </button>
                              <button
                                type="button"
                                onClick={handleSendReturnGift}
                                className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer active:scale-95"
                              >
                                <Send size={14} />
                                Send to Inviter
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-[11.5px] text-slate-600">
                          Paste your inviter&apos;s <span className="font-mono font-bold text-slate-800">{INVITER_PREFIX}...</span> code to verify them and generate a 1-time return gift code.
                        </p>

                        {!isRegularOrVip && (
                          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-semibold leading-snug">
                            <Lock size={15} className="shrink-0 mt-0.5 text-amber-700" />
                            <div className="space-y-1.5">
                              <p>
                                <strong>Regular / VIP Required:</strong> Upgrade to <strong>Job 1 or higher</strong> to verify an inviter code and send the 1-time gift code.
                              </p>
                              {onClose && (
                                <button
                                  type="button"
                                  onClick={onClose}
                                  className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-bold uppercase tracking-wider"
                                >
                                  Upgrade to Job 1+
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        <textarea
                          rows={2}
                          disabled={!isRegularOrVip}
                          value={inviterCodeInput}
                          onChange={(e) => {
                            setInviterCodeInput(e.target.value);
                            setInviterVerifyError(null);
                            setVerifiedInviter(null);
                          }}
                          placeholder={`Paste ${INVITER_PREFIX}... code or invite message`}
                          className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none focus:bg-white resize-none disabled:opacity-50 disabled:cursor-not-allowed"
                        />

                        {inviterVerifyError && (
                          <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium">
                            <AlertCircle size={14} className="shrink-0 mt-0.5" />
                            <span>{inviterVerifyError}</span>
                          </div>
                        )}

                        {!verifiedInviter ? (
                          <button
                            type="button"
                            disabled={!isRegularOrVip}
                            onClick={handleVerifyInviter}
                            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {isRegularOrVip ? 'Verify Inviter Code' : 'Regular / VIP (Job 1+) Required'}
                          </button>
                        ) : (
                          <div className="space-y-3">
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                              <div>
                                <p className="text-[10px] font-bold text-emerald-700 uppercase">Verified Inviter</p>
                                <p className="text-xs font-bold text-slate-900 mt-0.5">{verifiedInviter.name}</p>
                                <p className="text-[11px] font-mono text-slate-600">{verifiedInviter.maskedPhone}</p>
                              </div>
                              <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
                            </div>

                            {genError && (
                              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium">
                                {genError}
                              </div>
                            )}

                            <button
                              type="button"
                              disabled={genBusy}
                              onClick={handleGenerateOneTimeGift}
                              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                            >
                              {genBusy ? 'Generating...' : 'Generate 1-Time Gift Code for Inviter'}
                            </button>
                            <p className="text-[10px] text-slate-400 text-center">
                              One-time only: permanently locks on this account and device.
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card 1B: 10% Job-Join Gift Codes to Send to Inviter */}
                  {Array.isArray(inviteState.jobUpgradeGiftCodes) && inviteState.jobUpgradeGiftCodes.length > 0 && (
                    <div className="bg-white rounded-2xl p-4 border border-emerald-200 shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Sparkles size={16} className="text-emerald-600" />
                          <h3 className="text-sm font-bold text-slate-900">10% Job Gift Codes</h3>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                          Send to Inviter
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Because you joined a Book Rating Job, send these 10% gift codes to your inviter to redeem on their Gift page.
                      </p>
                      <div className="space-y-2.5">
                        {inviteState.jobUpgradeGiftCodes.map((entry) => (
                          <div key={`${entry.jobLevel}-${entry.code}`} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-900">{entry.jobLevel} (10% Gift)</span>
                              <span className="font-black text-emerald-700">+{entry.amount} {REWARD_UNIT}</span>
                            </div>
                            <div className="bg-slate-900 text-emerald-300 font-mono text-[10px] p-2.5 rounded-lg break-all select-all">
                              {entry.code}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await copyToClipboardSafe(entry.code);
                                  showToast(`${entry.jobLevel} 10% gift code copied!`);
                                }}
                                className="flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer active:scale-95"
                              >
                                <Copy size={12} /> Copy
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const msg = templates.shareReturnGift(
                                    entry.code,
                                    userName,
                                    entry.amount,
                                    `${entry.jobLevel} 10% job gift`
                                  );
                                  const r = await shareInviteText(msg, `${entry.jobLevel} Gift Code`);
                                  showToast(r === 'copied' ? 'Gift message copied!' : 'Ready to send!');
                                }}
                                className="flex items-center justify-center gap-1 py-2 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer active:scale-95"
                              >
                                <Send size={12} /> Send
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Card 2: Gift / Bonus Box */}
                  <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <Gift size={16} className="text-rose-500" />
                      <h3 className="text-sm font-bold text-slate-900">Gift / Bonus Box</h3>
                    </div>
                    <p className="text-[11.5px] text-slate-500">
                      Paste a friend&apos;s <span className="font-mono font-bold text-slate-700">{GIFT_PREFIX}...</span> invite code (+{INVITE_BONUS_AMOUNT} {REWARD_UNIT}), 10% job-join gift code, or any admin promo gift code.
                    </p>

                    <form onSubmit={handleRedeemGiftSubmit} className="space-y-3">
                      <textarea
                        rows={2}
                        value={redeemInput}
                        onChange={(e) => {
                          setRedeemInput(e.target.value);
                          setRedeemResult(null);
                        }}
                        placeholder={`Paste ${GIFT_PREFIX}... or promo code`}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-mono text-slate-800 focus:border-rose-500 focus:outline-none focus:bg-white resize-none"
                      />

                      {redeemResult && (
                        <div
                          className={cn(
                            'p-3 rounded-xl border text-xs space-y-0.5',
                            redeemResult.type === 'credited'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : redeemResult.type === 'pending'
                              ? 'bg-amber-50 border-amber-200 text-amber-900'
                              : 'bg-rose-50 border-rose-200 text-rose-700'
                          )}
                        >
                          <p className="font-bold flex items-center gap-1.5">
                            {redeemResult.type === 'credited' ? (
                              <CheckCircle2 size={14} />
                            ) : redeemResult.type === 'pending' ? (
                              <Lock size={14} />
                            ) : (
                              <AlertCircle size={14} />
                            )}
                            {redeemResult.title}
                          </p>
                          <p className="text-[11px] leading-relaxed">{redeemResult.detail}</p>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={redeemBusy}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-600 hover:to-rose-600 text-white text-xs font-bold shadow-sm active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                      >
                        {redeemBusy ? 'Verifying Code...' : 'Claim Gift Reward'}
                      </button>
                    </form>

                    {/* Claimed Invite Rewards List */}
                    {inviteState.claimedRewards.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                          Claimed Invite Rewards ({inviteState.claimedRewards.length})
                        </h4>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto">
                          {inviteState.claimedRewards.map((r) => (
                            <div
                              key={r.dedupeKey}
                              className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/80"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-800 truncate">{r.inviteeName}</p>
                                <p className="text-[10px] font-mono text-slate-400">
                                  •••{getPhoneTail(r.inviteePhoneKey)} · {new Date(r.createdAt).toLocaleDateString()}
                                </p>
                              </div>
                              <div className="text-right shrink-0 ml-2">
                                <p className="text-xs font-black text-slate-900 tabular-nums">
                                  +{r.amount} {REWARD_UNIT}
                                </p>
                                <span
                                  className={cn(
                                    'inline-block text-[9px] font-bold px-1.5 py-0.5 rounded uppercase mt-0.5',
                                    r.status === 'credited'
                                      ? 'bg-emerald-100 text-emerald-700'
                                      : 'bg-amber-100 text-amber-700'
                                  )}
                                >
                                  {r.status === 'credited' ? 'IN WALLET' : 'LOCKED'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Share Dialog */}
        <AnimatePresence>
          {showShareDialog && (
            <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
              <motion.div
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.92, opacity: 0 }}
                className="w-full max-w-xs bg-white rounded-2xl p-5 space-y-3 shadow-2xl"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">Share {APP_NAME} Invite</h3>
                  <button
                    type="button"
                    onClick={() => setShowShareDialog(false)}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Choose how you want to send your inviter code & +{INVITE_BONUS_AMOUNT} {REWARD_UNIT} instructions:
                </p>
                <button
                  type="button"
                  onClick={handleShareWebsiteLink}
                  className="w-full flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-blue-400 bg-slate-50 text-left cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                    <Share2 size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">Website / Download Link</p>
                    <p className="text-[10px] text-slate-500">Localized message with your code</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleShareApk}
                  className="w-full flex items-center gap-3 p-3 rounded-xl border border-slate-200 hover:border-emerald-400 bg-slate-50 text-left cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                    <Download size={16} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">Installed APK File</p>
                    <p className="text-[10px] text-slate-500">Share {APK_FILE_NAME} directly</p>
                  </div>
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* My Team Modal */}
        <AnimatePresence>
          {showTeamModal && (
            <div className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
              <motion.div
                initial={{ scale: 0.94, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.94, opacity: 0 }}
                className="w-full max-w-sm bg-white rounded-2xl overflow-hidden shadow-2xl max-h-[82vh] flex flex-col"
              >
                <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
                  <div>
                    <h3 className="text-sm font-bold">My Team ({effectiveInvitedCount})</h3>
                    <p className="text-[10px] text-slate-300">Direct invited members & rewards</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTeamModal(false)}
                    className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {loadingDirectory && unifiedTeam.length === 0 ? (
                    <p className="text-center text-xs text-slate-400 py-8">Loading team...</p>
                  ) : unifiedTeam.length === 0 ? (
                    <div className="text-center py-10 space-y-2">
                      <Users size={28} className="mx-auto text-slate-300" />
                      <p className="text-xs font-bold text-slate-600">No invited members yet</p>
                      <p className="text-[11px] text-slate-400">Share your inviter code to grow your team.</p>
                    </div>
                  ) : (
                    unifiedTeam.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/80"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                            {(m.name || 'M').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{m.name}</p>
                            <p className="text-[10px] font-mono text-slate-500">
                              •••{m.phoneTail} · {new Date(m.joinedAt).toLocaleDateString()}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0 ml-2">
                          <p className="text-xs font-black text-slate-900 tabular-nums">
                            +{m.amount} {REWARD_UNIT}
                          </p>
                          <span
                            className={cn(
                              'inline-block text-[9px] font-bold px-1.5 py-0.5 rounded uppercase',
                              m.status === 'credited'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-700'
                            )}
                          >
                            {m.status === 'credited' ? 'IN WALLET' : 'LOCKED'}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Reset Book Rating Cycle Modal */}
        <AnimatePresence>
          {showResetModal && (
            <div className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
              <motion.div
                initial={{ scale: 0.94, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.94, opacity: 0 }}
                className="w-full max-w-sm bg-white rounded-2xl overflow-hidden shadow-2xl"
              >
                <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold">Reset Book Cycle</h3>
                    <p className="text-[10px] text-slate-300">Complete all 3 checks to start Cycle #{nextCycleNumber}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowResetModal(false)}
                    className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="p-4 space-y-3">
                  {/* Checklist Row 1 */}
                  <div
                    className={cn(
                      'flex items-center gap-3 p-3 rounded-xl border',
                      tasksComplete ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'
                    )}
                  >
                    <div
                      className={cn(
                        'w-6 h-6 rounded-full flex items-center justify-center shrink-0',
                        tasksComplete ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                      )}
                    >
                      {tasksComplete ? <Check size={14} /> : <span className="text-[10px] font-bold">1</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-900">Complete All Daily Book Ratings</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {tasksClaimedToday}/{taskCount} books rated today
                      </p>
                    </div>
                  </div>

                  {/* Checklist Row 2 */}
                  <div
                    className={cn(
                      'flex items-center gap-3 p-3 rounded-xl border',
                      hasWithdrawalInCycle ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'
                    )}
                  >
                    <div
                      className={cn(
                        'w-6 h-6 rounded-full flex items-center justify-center shrink-0',
                        hasWithdrawalInCycle ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                      )}
                    >
                      {hasWithdrawalInCycle ? <Check size={14} /> : <span className="text-[10px] font-bold">2</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-900">Withdrawal Submitted in Cycle</p>
                      <p className="text-[11px] text-slate-500">
                        {hasWithdrawalInCycle
                          ? 'Verified withdrawal record found'
                          : 'Submit at least 1 withdrawal (pending or approved)'}
                      </p>
                    </div>
                  </div>

                  {/* Checklist Row 3 */}
                  <div
                    className={cn(
                      'flex items-center gap-3 p-3 rounded-xl border',
                      invitesMet ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'
                    )}
                  >
                    <div
                      className={cn(
                        'w-6 h-6 rounded-full flex items-center justify-center shrink-0',
                        invitesMet ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                      )}
                    >
                      {invitesMet ? <Check size={14} /> : <span className="text-[10px] font-bold">3</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-900">Team Invite Requirement</p>
                      <p className="text-[11px] text-slate-600 tabular-nums">
                        {effectiveInvitedCount}/{requiredInvites} invited members
                      </p>
                      <p className="text-[9.5px] text-slate-400 mt-0.5">
                        Targets: {CYCLE_RESET_THRESHOLDS.slice(0, 6).join(', ')}… then +100
                      </p>
                    </div>
                  </div>

                  {resetFeedback && (
                    <div
                      className={cn(
                        'p-2.5 rounded-xl text-xs font-medium',
                        resetFeedback.type === 'ok'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      )}
                    >
                      {resetFeedback.msg}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!isCycleResetEligible || resetBusy}
                    onClick={handleConfirmCycleReset}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {resetBusy ? 'Starting Cycle...' : `Start Cycle #${nextCycleNumber}`}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
