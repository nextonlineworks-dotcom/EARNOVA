import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Check, 
  X, 
  Shield, 
  AlertCircle, 
  User as UserIcon, 
  ArrowUpCircle, 
  Wallet, 
  Loader2, 
  Bell, 
  ArrowLeft,
  MessageSquare,
  ChevronDown,
  Users,
  Send,
  LogOut,
  Trash2,
  Plus,
  Play,
  Film,
  Star,
  ExternalLink,
  Search,
  Image,
  RefreshCw,
  TrendingUp,
  Gift,
  Sparkles,
  Copy
} from 'lucide-react';
import { db, auth, handleFirestoreError, OperationType, isUserAdmin, getUserDocId } from '../lib/firebase';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  getDocs,
  doc, 
  updateDoc,
  setDoc,
  addDoc,
  deleteDoc,
  orderBy,
  serverTimestamp
} from 'firebase/firestore';
import { cn } from '../lib/utils';
import WebApp from '@twa-dev/sdk';
import { compressImage } from '../lib/imageCompressor';
import {
  AdminGateScreen,
  AmountCodeGeneratorCard,
  AuditLedgerDesk,
  GiftCodesDesk,
  ReceivingAccountsAndPricingDesk,
  UnlockOrderCodesDesk,
  UserQuickControlsModal,
  WhiteScreenLockoutDesk,
} from './AdminVerificationDesks';
import {
  GeneratedCodeEntry,
  appendAuditLog,
  formatPhoneDisplay,
  generateSignedAmountCode,
  getCodeLedger,
  getLocalAdminGateHash,
  getUsedCodes,
  markWithdrawalOrderPaid,
  recordUsedPhone,
  saveCodeToLedger,
  sha256Pin,
} from '../utils/verificationEngine';
import { lockServerAdminGate, syncAuditLog, syncGeneratedCode, syncUserSnapshot } from '../utils/offlineSync';
import {
  AdminInvitedMember,
  INVITE_BONUS_AMOUNT,
  getPhoneTail,
  normalizeInvitePhone,
} from '../utils/inviteGiftCodeEngine';
import { generateRealisticAdminMember } from '../utils/inviteStorage';
import { apiUrl } from '../lib/apiConfig';

function cleanPhoneTo9Digits(phone: string): string {
  if (!phone) return '';
  const clean = phone.trim().replace(/\D/g, ''); // keep only digits
  return clean.slice(-9); // get the last 9 digits
}

type AdminTab = 'DEPOSITS' | 'WITHDRAWALS' | 'USERS' | 'TASKS' | 'ADS' | 'PAYMENTS' | 'CODES' | 'UNLOCKS' | 'SECURITY' | 'AUDIT';
type UserFilter = 'ALL' | 'INTERN' | 'REGULAR';

interface AdminCouncilProps {
  onBack: () => void;
}

export function AdminCouncil({ onBack }: AdminCouncilProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('USERS');
  const [userFilter, setUserFilter] = useState<UserFilter>('ALL');
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [recharges, setRecharges] = useState<any[]>([]);
  const [rechargeFilter, setRechargeFilter] = useState<'pending' | 'code' | 'approved' | 'rejected'>('pending');
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [withdrawalFilter, setWithdrawalFilter] = useState<'pending' | 'code' | 'approved' | 'rejected'>('pending');
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Require SHA-256 Admin Gate unlock for each console session
  const [isActivated, setIsActivated] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState<GeneratedCodeEntry[]>(() => getCodeLedger());
  const [usedCodesState, setUsedCodesState] = useState<string[]>(() => getUsedCodes());
  const [depositPrefill, setDepositPrefill] = useState<{ phone: string; amount: string; ref: string; txId?: string } | null>(null);
  const [withdrawPrefill, setWithdrawPrefill] = useState<{ phone: string; amount: string; ref: string; txId?: string } | null>(null);
  const [autoSignedBanner, setAutoSignedBanner] = useState<{ code: string; phone: string; kind: 'recharge' | 'withdrawal' } | null>(null);
  const [quickControlUser, setQuickControlUser] = useState<any | null>(null);
  const [activationCode, setActivationCode] = useState('');
  const [codeError, setCodeError] = useState(false);

  const getLinkedUser = (itemUserId: string) => {
    if (!itemUserId) return undefined;
    return users.find(u => {
      if (u.id === itemUserId || u.phoneNumber === itemUserId) return true;
      const uId9 = cleanPhoneTo9Digits(u.id || '');
      const uPhone9 = cleanPhoneTo9Digits(u.phoneNumber || '');
      const itemUser9 = cleanPhoneTo9Digits(itemUserId || '');
      return (uId9 && uId9 === itemUser9) || (uPhone9 && uPhone9 === itemUser9);
    });
  };

  const [chats, setChats] = useState<any[]>([]);
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [replyText, setReplyText] = useState('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Video task state variables
  const [createdTasks, setCreatedTasks] = useState<any[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskUrl, setTaskUrl] = useState('');
  const [taskLevel, setTaskLevel] = useState<string>('ALL');
  const [taskCommission, setTaskCommission] = useState('');
  const [taskCategory, setTaskCategory] = useState('BOOK RATING');
  const [isUploadingTask, setIsUploadingTask] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);
  const [previewVideoTitle, setPreviewVideoTitle] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // States for advertisement management
  const [advertisements, setAdvertisements] = useState<any[]>([]);
  const [selectedAdFileBase64, setSelectedAdFileBase64] = useState<string | null>(null);
  const [selectedAdFileName, setSelectedAdFileName] = useState('');
  const [isUploadingAd, setIsUploadingAd] = useState(false);
  const [deletingAdId, setDeletingAdId] = useState<string | null>(null);
  const [confirmingAdId, setConfirmingAdId] = useState<string | null>(null);

  // States for user management popups & balance adjustments
  const [selectedUserForManagement, setSelectedUserForManagement] = useState<any | null>(null);
  const [walletToAdjust, setWalletToAdjust] = useState<'personal' | 'income'>('personal');
  const [adjustAmountStr, setAdjustAmountStr] = useState<string>('');
  const [adminTeamTab, setAdminTeamTab] = useState<'A' | 'B' | 'C'>('A');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState<string>('');
  const [expandedPartnerUserIds, setExpandedPartnerUserIds] = useState<Record<string, boolean>>({});
  const [inviteCountDeltaMap, setInviteCountDeltaMap] = useState<Record<string, string>>({});
  const [lockedAmountDeltaMap, setLockedAmountDeltaMap] = useState<Record<string, string>>({});

  // States for Editable payment methods
  const [telebirrAccount, setTelebirrAccount] = useState('0926193920');
  const [telebirrHolder, setTelebirrHolder] = useState('Leykun');
  const [cbeAccount, setCbeAccount] = useState('1000419524747');
  const [cbeHolder, setCbeHolder] = useState('Leykun jemaneh');
  const [isUpdatingPayments, setIsUpdatingPayments] = useState(false);

  // States for promo codes management
  const [promoCodes, setPromoCodes] = useState<any[]>([]);
  const [newCodeString, setNewCodeString] = useState('');
  const [newCodeType, setNewCodeType] = useState<'gift_box' | 'lucky_wheel'>('gift_box');
  const [newCodeAmount, setNewCodeAmount] = useState<string>('100');
  const [newCodeMaxUses, setNewCodeMaxUses] = useState<string>('1');
  const [newCodeMaxUsesPerUser, setNewCodeMaxUsesPerUser] = useState<string>('1');
  const [newCodeTargetUser, setNewCodeTargetUser] = useState('');
  const [isGeneratingCode, setIsGeneratingCode] = useState(false);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  useEffect(() => {
    if (!isActivated || activeTab !== 'CODES') return;

    const q = query(
      collection(db, 'promo_codes'),
      orderBy('createdAt', 'desc')
    );

    const unsub = onSnapshot(q, (snapshot) => {
      setPromoCodes(snapshot.docs.map(doc => ({ 
        id: doc.id, 
        ...doc.data()
      })));
    }, (err) => {
      console.warn("Promo codes listener error (no index or empty fallback):", err);
      // Fallback query without orderBy to ensure it works even if index isn't built yet
      const qFallback = query(collection(db, 'promo_codes'));
      onSnapshot(qFallback, (snapshot) => {
        setPromoCodes(snapshot.docs.map(doc => ({ 
          id: doc.id, 
          ...doc.data()
        })));
      });
    });

    return () => unsub();
  }, [activeTab, isActivated]);

  const handleGenerateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = newCodeString.trim().toUpperCase();

    if (!cleanCode) {
      alert("Please enter or generate a code string");
      return;
    }

    setIsGeneratingCode(true);
    try {
      const { doc, getDoc, setDoc } = await import('firebase/firestore');
      const codeRef = doc(db, 'promo_codes', cleanCode);
      const codeSnap = await getDoc(codeRef);

      if (codeSnap.exists()) {
        alert("This code already exists! Please choose a unique code.");
        setIsGeneratingCode(false);
        return;
      }

      const amountVal = Number(newCodeAmount) || 0;
      const maxUsesVal = Number(newCodeMaxUses) || 1;
      const maxUsesPerUserVal = Number(newCodeMaxUsesPerUser) || 1;
      const targetUserVal = newCodeTargetUser.trim();

      await setDoc(codeRef, {
        code: cleanCode,
        type: newCodeType,
        amount: amountVal,
        maxUses: maxUsesVal,
        maxUsesPerUser: maxUsesPerUserVal,
        targetUser: targetUserVal || null,
        claimedCount: 0,
        claimedUsers: [],
        createdAt: serverTimestamp()
      });

      setNewCodeString('');
      setNewCodeTargetUser('');
      setNewCodeMaxUsesPerUser('1');
      setSuccessToast(`Code ${cleanCode} generated successfully!`);
      setTimeout(() => setSuccessToast(null), 3000);
      if (WebApp?.HapticFeedback) {
        WebApp.HapticFeedback.notificationOccurred('success');
      }
    } catch (err: any) {
      console.error("Error creating promo code:", err);
      alert("Failed to create code: " + err.message);
    } finally {
      setIsGeneratingCode(false);
    }
  };

  const handleDeleteCode = async (codeId: string) => {
    if (!confirm(`Are you sure you want to delete the code "${codeId}"?`)) return;
    try {
      const { doc, deleteDoc } = await import('firebase/firestore');
      await deleteDoc(doc(db, 'promo_codes', codeId));
      setSuccessToast(`Code ${codeId} deleted successfully.`);
      setTimeout(() => setSuccessToast(null), 3000);
    } catch (err: any) {
      alert("Failed to delete code: " + err.message);
    }
  };

  // Monthly salaries states
  const [distributingSalaries, setDistributingSalaries] = useState(false);
  const [salaryResults, setSalaryResults] = useState<any[] | null>(null);
  const [salaryError, setSalaryError] = useState<string | null>(null);
  const [recentSalaries, setRecentSalaries] = useState<any[]>([]);
  const [loadingSalaries, setLoadingSalaries] = useState(false);

  // States for zero-member system wipe
  const [isWipingSystem, setIsWipingSystem] = useState(false);
  const [showWipeConfirm, setShowWipeConfirm] = useState(false);
  const [wipeCodeInput, setWipeCodeInput] = useState('');

  // Calculates Levels (A, B, C) direct & indirect subordinates
  const getActiveTeamLists = (managedUser: any) => {
    if (!managedUser) return { A: [], B: [], C: [] };
    
    const managedPhone = (managedUser.phoneNumber || '').trim();
    const managedId = (managedUser.id || '').trim();
    
    // Real referrals registered in Firestore (where invitedBy matches phone number or ID)
    const realA = users.filter(u => {
      const invBy = (u.invitedBy || '').trim();
      return invBy && (invBy === managedPhone || invBy === managedId) && u.status !== 'inactive';
    });
    
    const realB = users.filter(u => {
      const invBy = (u.invitedBy || '').trim();
      return invBy && realA.some(a => {
        const aPhone = (a.phoneNumber || '').trim();
        const aId = (a.id || '').trim();
        return invBy === aPhone || invBy === aId;
      }) && u.status !== 'inactive';
    });
    
    const realC = users.filter(u => {
      const invBy = (u.invitedBy || '').trim();
      return invBy && realB.some(b => {
        const bPhone = (b.phoneNumber || '').trim();
        const bId = (b.id || '').trim();
        return invBy === bPhone || invBy === bId;
      }) && u.status !== 'inactive';
    });
    
    return {
      A: realA,
      B: realB,
      C: realC
    };
  };

  // URL Classification Helpers for Preview Players
  function isYouTubeUrl(url: string) {
    if (!url) return false;
    return url.includes('youtube.com') || url.includes('youtu.be');
  }

  function getYouTubeEmbedUrl(url: string) {
    if (!url) return '';
    let id = '';
    try {
      if (url.includes('youtube.com/embed/')) {
        const cleanUrl = url.split('?')[0];
        return `${cleanUrl}?autoplay=1&controls=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&disablekb=1&fs=0&cc_load_policy=0&cc_lang_pref=en`;
      }
      if (url.includes('youtu.be/')) {
        id = url.split('youtu.be/')[1]?.split('?')[0] || '';
      } else if (url.includes('youtube.com/watch')) {
        id = url.split('v=')[1]?.split('&')[0] || '';
      } else if (url.includes('youtube.com/shorts/')) {
        id = url.split('youtube.com/shorts/')[1]?.split('?')[0] || '';
      }
      if (id) {
        return `https://www.youtube.com/embed/${id}?autoplay=1&controls=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&disablekb=1&fs=0&cc_load_policy=0&cc_lang_pref=en`;
      }
    } catch (err) {
      console.error("Url parsing error", err);
    }
    return '';
  }

  function isTikTokUrl(url: string) {
    if (!url) return false;
    return url.includes('tiktok.com');
  }

  function getTikTokEmbedUrl(url: string) {
    if (!url) return '';
    try {
      const videoMatch = url.match(/\/video\/(\d+)/);
      if (videoMatch && videoMatch[1]) {
        return `https://www.tiktok.com/embed/v2/${videoMatch[1]}`;
      }
      if (url.includes('tiktok.com/embed/')) {
        return url;
      }
    } catch (err) {
      console.error("TikTok URL parsing error", err);
    }
    return '';
  }

  function isVimeoUrl(url: string) {
    if (!url) return false;
    return url.includes('vimeo.com');
  }

  function getVimeoEmbedUrl(url: string) {
    if (!url) return '';
    try {
      const match = url.match(/vimeo\.com\/(\d+)/);
      if (match && match[1]) {
        return `https://player.vimeo.com/video/${match[1]}`;
      }
    } catch (err) {}
    return '';
  }

  function isDirectVideoUrl(url: string) {
    if (!url) return false;
    const cleanUrl = url.split('?')[0].toLowerCase();
    return cleanUrl.endsWith('.mp4') || 
           cleanUrl.endsWith('.webm') || 
           cleanUrl.endsWith('.ogg') || 
           cleanUrl.endsWith('.mov') ||
           url.includes('.mp4?') ||
           url.includes('.webm?') ||
           url.includes('.ogg?') ||
           url.includes('.mov?');
  }

  useEffect(() => {
    if (isUserAdmin()) {
      setIsActivated(true);
      setError(null);
      setLoading(false);
      return;
    }

    setError(null);
    setLoading(false);
  }, []);

  const fetchAdminData = async () => {
    if (!isActivated && !isUserAdmin()) return;

    setError(null);
    setLoading(true);

    try {
      // 1. Fetch all recharges
      const qRecharges = query(collection(db, 'recharges'));
      const rechargeSnap = await getDocs(qRecharges);
      setRecharges(rechargeSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

      // 2. Fetch all withdrawals
      const qWithdrawals = query(collection(db, 'withdrawals'));
      const withdrawSnap = await getDocs(qWithdrawals);
      setWithdrawals(withdrawSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

      // 3. Fetch all registered users
      const qUsers = query(collection(db, 'users'));
      const usersSnap = await getDocs(qUsers);
      const allFetchedUsers = usersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      // Filter out any anonymous guest user from the display lists
      const filteredRealUsers = allFetchedUsers.filter((u: any) => !u.id.startsWith('guest_') && !(u.phoneNumber || '').startsWith('guest_'));
      setUsers(filteredRealUsers);

      // Identify anonymous guest users and delete them from Firestore silently to clean up the DB
      const anonymousGuestUsers = allFetchedUsers.filter((u: any) => u.id.startsWith('guest_') || (u.phoneNumber || '').startsWith('guest_'));
      if (anonymousGuestUsers.length > 0) {
        const { deleteDoc, doc } = await import('firebase/firestore');
        Promise.all(
          anonymousGuestUsers.map(async (u) => {
            try {
              await deleteDoc(doc(db, 'users', u.id));
            } catch (err) {
              console.warn(`Failed to silent-delete anonymous guest user ${u.id}:`, err);
            }
          })
        );
      }

      // 4. Fetch all chats
      const qChats = query(collection(db, 'chats'), orderBy('lastUpdated', 'desc'));
      const chatsSnap = await getDocs(qChats);
      setChats(chatsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

      // 5. Fetch custom video task uploads
      const qTasks = query(collection(db, 'tasks'));
      const tasksSnap = await getDocs(qTasks);
      setCreatedTasks(tasksSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

      // 6. Fetch all uploaded ads
      const qAdvertisements = query(collection(db, 'advertisements'));
      const adsSnap = await getDocs(qAdvertisements);
      setAdvertisements(adsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

      // 7. Get payment settings
      const { getDoc } = await import('firebase/firestore');
      const docRef = doc(db, 'system_config', 'payment_info');
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data();
        if (data.telebirrAccount) setTelebirrAccount(data.telebirrAccount);
        if (data.telebirrHolder) setTelebirrHolder(data.telebirrHolder);
        if (data.cbeAccount) setCbeAccount(data.cbeAccount);
        if (data.cbeHolder) setCbeHolder(data.cbeHolder);
      }

      // Fetch monthly position salary payouts
      try {
        setLoadingSalaries(true);
        const { getDocs, collection } = await import('firebase/firestore');
        const salarySnap = await getDocs(collection(db, 'salary_payouts'));
        const salaries = salarySnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        salaries.sort((a: any, b: any) => {
          const tA = a.timestamp?.toDate ? a.timestamp.toDate().getTime() : (a.timestamp ? new Date(a.timestamp).getTime() : 0);
          const tB = b.timestamp?.toDate ? b.timestamp.toDate().getTime() : (b.timestamp ? new Date(b.timestamp).getTime() : 0);
          return tB - tA;
        });
        setRecentSalaries(salaries);
      } catch (e) {
        console.warn("Could not fetch salary payouts in admin council loading:", e);
      } finally {
        setLoadingSalaries(false);
      }
    } catch (err: any) {
      console.error("Error loading administrative data collections:", err);
      const errMsg = err?.message || err?.toString() || "";
      if (errMsg.toLowerCase().includes('quota') || errMsg.toLowerCase().includes('exhausted') || errMsg.toLowerCase().includes('limit')) {
        setError("Database daily limit reached (Firestore Quota Exceeded). Please upgrade your Firebase plan or wait 24 hours to reload.");
      } else if (errMsg.toLowerCase().includes('permission') || errMsg.toLowerCase().includes('denied')) {
        setError("Permission Denied: Make sure your account has high-privilege access rules enabled.");
      } else {
        setError(`Failed to read dataset: ${errMsg}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const currentUserUid = auth.currentUser?.uid || null;
  useEffect(() => {
    fetchAdminData();
  }, [currentUserUid, isActivated]);

  useEffect(() => {
    if (!selectedChat) {
      setChatMessages([]);
      return;
    }

    const q = query(
      collection(db, 'chats', selectedChat, 'messages'),
      orderBy('timestamp', 'asc')
    );

    const unsub = onSnapshot(q, (snapshot) => {
      setChatMessages(snapshot.docs.map(doc => ({ 
        id: doc.id, 
        ...doc.data(),
        time: (doc.data() as any).timestamp?.toDate?.()?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) || '...'
      })));
    }, (err) => {
      console.error("Messages listener error in Admin:", err);
      try {
        handleFirestoreError(err, OperationType.LIST, `chats/${selectedChat}/messages`);
      } catch (e) {}
    });

    return () => unsub();
  }, [selectedChat]);

  const handleSendReply = async () => {
    if (!replyText.trim() || !selectedChat) return;

    try {
      const text = replyText;
      setReplyText('');
      
      const { getDoc, setDoc } = await import('firebase/firestore');
      const chatRef = doc(db, 'chats', selectedChat);
      const chatSnap = await getDoc(chatRef);
      
      await addDoc(collection(db, 'chats', selectedChat, 'messages'), {
        text,
        senderId: 'admin',
        recipientId: selectedChat,
        sender: 'admin',
        timestamp: serverTimestamp(),
        chatId: selectedChat
      });

      if (!chatSnap.exists()) {
        const associatedUser = users.find(u => u.id === selectedChat || u.phoneNumber === selectedChat);
        await setDoc(chatRef, {
          userName: associatedUser?.fullName || 'Anonymous User',
          lastMessage: text,
          lastUpdated: serverTimestamp(),
          status: 'active'
        });
      } else {
        await updateDoc(chatRef, {
          lastMessage: text,
          lastUpdated: serverTimestamp()
        });
      }

      WebApp.HapticFeedback.impactOccurred('light');
    } catch (e) {
      console.error("Reply error", e);
    }
  };

  const handleActivate = () => {
    WebApp.HapticFeedback.notificationOccurred('success');
    localStorage.setItem('admin_console_activated', 'true');
    setIsActivated(true);
  };

  const handleUploadTask = async (e: any) => {
    e.preventDefault();
    if (!taskTitle.trim() || !taskUrl.trim()) {
      alert("Please fill in the Title and Video URL!");
      return;
    }
    
    setIsUploadingTask(true);
    try {
      await addDoc(collection(db, 'tasks'), {
        title: taskTitle.trim(),
        url: taskUrl.trim(),
        level: taskLevel.toUpperCase(),
        commission: parseFloat(taskCommission) || 5.0,
        category: taskCategory.toUpperCase(),
        timestamp: serverTimestamp() || new Date()
      });
      
      WebApp.HapticFeedback.notificationOccurred('success');
      setTaskTitle('');
      setTaskUrl('');
      setTaskCommission('');
      alert("Book Rating Task uploaded successfully into the task center!");
    } catch (err: any) {
      console.error("Task upload error:", err);
      alert("Failed to upload task: " + err.message);
    } finally {
      setIsUploadingTask(false);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      await deleteDoc(doc(db, 'tasks', taskId));
      WebApp.HapticFeedback.notificationOccurred('success');
      setSuccessToast("Book rating task deleted successfully!");
      setTimeout(() => setSuccessToast(null), 3000);
    } catch (err: any) {
      console.error("Task deletion error:", err);
      setSuccessToast("Failed to delete book rating task: " + err.message);
      setTimeout(() => setSuccessToast(null), 4000);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Please select an image file (PNG, JPG, JPEG, WEBP).');
      return;
    }

    setSelectedAdFileName("Compressing image... " + file.name);
    try {
      // Scale down to max 1000px and compress to high-quality JPEG (around 40-100KB)
      const compressedBase64 = await compressImage(file, 1000, 1000, 0.75);
      setSelectedAdFileBase64(compressedBase64);
      setSelectedAdFileName(file.name);
    } catch (err: any) {
      console.error("Compression error:", err);
      alert("Failed to read and compress image check your file format.");
      setSelectedAdFileName("");
    }
  };

  const handleUploadAd = async (e: any) => {
    e.preventDefault();
    if (!selectedAdFileBase64) {
      alert("Please choose/upload an image from your gallery first!");
      return;
    }
    
    setIsUploadingAd(true);
    try {
      await addDoc(collection(db, 'advertisements'), {
        imageUrl: selectedAdFileBase64,
        timestamp: serverTimestamp() || new Date()
      });
      
      if (WebApp?.HapticFeedback) {
        WebApp.HapticFeedback.notificationOccurred('success');
      }
      setSelectedAdFileBase64(null);
      setSelectedAdFileName('');
      setSuccessToast("Advertisement Image published successfully!");
      setTimeout(() => setSuccessToast(null), 3000);
    } catch (err: any) {
      console.error("Ad upload error:", err);
      alert("Failed to add Ad: " + err.message);
    } finally {
      setIsUploadingAd(false);
    }
  };

  const handleDeleteAd = async (adId: string) => {
    try {
      setDeletingAdId(adId);
      await deleteDoc(doc(db, 'advertisements', adId));
      WebApp.HapticFeedback.notificationOccurred('success');
      setSuccessToast("Advertisement removed successfully!");
      setTimeout(() => setSuccessToast(null), 3000);
    } catch (err: any) {
      console.error("Ad delete error:", err);
      alert("Failed to delete Ad: " + err.message);
    } finally {
      setDeletingAdId(null);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    const confirmed = window.confirm("Are you absolutely sure you want to permanently delete this user? This action cannot be undone.");
    if (!confirmed) return;

    const previousUsers = [...users];

    try {
      WebApp.HapticFeedback.notificationOccurred('warning');
      
      // Optimistic update: instantly remove from UI
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      if (selectedUserForManagement && selectedUserForManagement.id === userId) {
        setSelectedUserForManagement(null);
      }
      setSuccessToast("User permanently removed from system!");
      setTimeout(() => setSuccessToast(null), 3000);

      // Perform actual delete in Firestore background
      await deleteDoc(doc(db, 'users', userId));
    } catch (err: any) {
      // Revert state if backend request failed
      setUsers(previousUsers);
      console.error("User deletion error:", err);
      alert("Failed to delete user: " + err.message);
    }
  };

  const handleToggleUserStatus = async (userId: string, currentStatus: string) => {
    try {
      WebApp.HapticFeedback.impactOccurred('light');
      const newStatus = currentStatus === 'active' ? 'inactive' : 'active';
      await setDoc(doc(db, 'users', userId), { status: newStatus }, { merge: true });
      
      setUsers((prevUsers) =>
        prevUsers.map((u) => (u.id === userId ? { ...u, status: newStatus } : u))
      );

      if (selectedUserForManagement && selectedUserForManagement.id === userId) {
        setSelectedUserForManagement((prev: any) => ({
          ...prev,
          status: newStatus
        }));
      }
    } catch (error) {
      console.error("Status update error:", error);
    }
  };

  const handleUpdateUserPassword = async (userId: string, newPassword: string) => {
    try {
      if (!newPassword || newPassword.trim().length < 4) {
        alert("Please enter a valid password (at least 4 characters)");
        return;
      }
      WebApp.HapticFeedback.impactOccurred('medium');
      const userRef = doc(db, 'users', userId);
      await setDoc(userRef, {
        password: newPassword.trim()
      }, { merge: true });
      
      WebApp.HapticFeedback.notificationOccurred('success');
      setSuccessToast(`Successfully updated user password to ${newPassword.trim()}!`);
      setTimeout(() => setSuccessToast(null), 3000);
      
      setUsers((prevUsers) => 
        prevUsers.map(u => u.id === userId ? { ...u, password: newPassword.trim() } : u)
      );

      if (selectedUserForManagement && selectedUserForManagement.id === userId) {
        setSelectedUserForManagement((prev: any) => ({
          ...prev,
          password: newPassword.trim()
        }));
      }
      setNewPasswordInput('');
    } catch (err: any) {
      console.error("Password update error:", err);
      alert("Failed to update password: " + err.message);
    }
  };

  const handleAdjustUserBalance = async (userId: string, targetWallet: 'personal' | 'income', action: 'add' | 'reduce', amount: number) => {
    try {
      if (isNaN(amount) || amount <= 0) {
        alert("Please enter a valid amount greater than 0");
        return;
      }
      WebApp.HapticFeedback.impactOccurred('medium');
      const userRef = doc(db, 'users', userId);
      const { increment } = await import('firebase/firestore');
      const adjustment = action === 'add' ? amount : -amount;
      
      await setDoc(userRef, {
        [targetWallet]: increment(adjustment)
      }, { merge: true });
      
      WebApp.HapticFeedback.notificationOccurred('success');
      setSuccessToast(`Successfully ${action === 'add' ? 'added' : 'reduced'} ${amount} ETB!`);
      setTimeout(() => setSuccessToast(null), 3000);
      
      if (selectedUserForManagement && selectedUserForManagement.id === userId) {
        setSelectedUserForManagement((prev: any) => ({
          ...prev,
          [targetWallet]: (prev[targetWallet] || 0) + adjustment
        }));
      }
    } catch (err: any) {
      console.error("Balance adjustment error:", err);
      alert("Failed to adjust balance: " + err.message);
    }
  };

  const handleAdminAdjustInvitedCount = async (
    targetUser: any,
    mode: 'add' | 'remove',
    rawDelta: string
  ) => {
    const delta = Math.max(1, Math.floor(Number(rawDelta) || 1));
    try {
      const currentAdminMembers: AdminInvitedMember[] = Array.isArray(targetUser.adminInvitedMembers)
        ? [...targetUser.adminInvitedMembers]
        : [];
      const currentCount = Number(targetUser.referralCount) || 0;
      let nextMembers: AdminInvitedMember[];
      let nextCount: number;

      if (mode === 'add') {
        const added: AdminInvitedMember[] = [];
        for (let i = 0; i < delta; i++) {
          added.push(generateRealisticAdminMember(currentAdminMembers.length + i, 'credited'));
        }
        nextMembers = [...added, ...currentAdminMembers];
        nextCount = Math.max(currentCount + delta, nextMembers.length);
      } else {
        nextMembers = currentAdminMembers.slice(delta);
        nextCount = Math.max(0, currentCount - delta);
      }

      await setDoc(
        doc(db, 'users', targetUser.id),
        {
          adminInvitedMembers: nextMembers,
          referralCount: nextCount,
        },
        { merge: true }
      );

      setUsers((prev) =>
        prev.map((u) =>
          u.id === targetUser.id
            ? { ...u, adminInvitedMembers: nextMembers, referralCount: nextCount }
            : u
        )
      );
      if (selectedUserForManagement?.id === targetUser.id) {
        setSelectedUserForManagement((prev: any) => ({
          ...prev,
          adminInvitedMembers: nextMembers,
          referralCount: nextCount,
        }));
      }

      const phone = targetUser.phoneNumber || targetUser.id;
      syncUserSnapshot({
        ...targetUser,
        adminInvitedMembers: nextMembers,
        referralCount: nextCount,
      }).catch(() => {});
      const audit = appendAuditLog({
        userId: targetUser.id,
        phone,
        actionType: 'ADMIN_INVITE_COUNT_ADJUST',
        description: `${mode === 'add' ? 'Added' : 'Removed'} ${delta} invited member(s) for ${phone} (now ${nextCount}).`,
      });
      syncAuditLog(audit).catch(() => {});

      setInviteCountDeltaMap((prev) => ({ ...prev, [targetUser.id]: '' }));
      WebApp.HapticFeedback.notificationOccurred('success');
      setSuccessToast(`Invited count updated to ${nextCount}`);
      setTimeout(() => setSuccessToast(null), 2600);
    } catch (err: any) {
      console.error('Failed to adjust invited count:', err);
      alert('Failed to adjust invited count: ' + (err?.message || err));
    }
  };

  const handleAdminAdjustLockedAmount = async (
    targetUser: any,
    mode: 'add' | 'remove',
    rawDelta: string
  ) => {
    const delta = Number(rawDelta) || INVITE_BONUS_AMOUNT;
    if (delta <= 0) return;
    try {
      const currentLocked = Number(targetUser.pendingInviteEarnings) || 0;
      const nextLocked = mode === 'add' ? currentLocked + delta : Math.max(0, currentLocked - delta);

      await setDoc(
        doc(db, 'users', targetUser.id),
        { pendingInviteEarnings: nextLocked },
        { merge: true }
      );

      setUsers((prev) =>
        prev.map((u) =>
          u.id === targetUser.id ? { ...u, pendingInviteEarnings: nextLocked } : u
        )
      );
      if (selectedUserForManagement?.id === targetUser.id) {
        setSelectedUserForManagement((prev: any) => ({
          ...prev,
          pendingInviteEarnings: nextLocked,
        }));
      }

      const phone = targetUser.phoneNumber || targetUser.id;
      syncUserSnapshot({ ...targetUser, pendingInviteEarnings: nextLocked }).catch(() => {});
      const audit = appendAuditLog({
        userId: targetUser.id,
        phone,
        actionType: 'ADMIN_LOCKED_AMOUNT_ADJUST',
        description: `${mode === 'add' ? 'Added' : 'Removed'} ${delta} ETB locked invite balance for ${phone} (now ${nextLocked} ETB).`,
      });
      syncAuditLog(audit).catch(() => {});

      setLockedAmountDeltaMap((prev) => ({ ...prev, [targetUser.id]: '' }));
      WebApp.HapticFeedback.notificationOccurred('success');
      setSuccessToast(`Locked amount updated to ${nextLocked.toLocaleString()} ETB`);
      setTimeout(() => setSuccessToast(null), 2600);
    } catch (err: any) {
      console.error('Failed to adjust locked amount:', err);
      alert('Failed to adjust locked amount: ' + (err?.message || err));
    }
  };

  const handleApproveRecharge = async (rechargeId: string) => {
    try {
      setProcessingId(rechargeId);
      WebApp.HapticFeedback.impactOccurred('medium');
      
      const rechargeRef = doc(db, 'recharges', rechargeId);
      const rechargeSnap = recharges.find(r => r.id === rechargeId);
      
      if (!rechargeSnap) throw new Error("Recharge document not found in state");

      const userId = rechargeSnap.userId;
      const amount = rechargeSnap.amount;

      // Update recharge status
      await updateDoc(rechargeRef, { status: 'approved' });

      // Update user balance in their profile document
      const userRef = doc(db, 'users', userId);
      
      const { increment } = await import('firebase/firestore');
      await setDoc(userRef, {
        personal: increment(amount),
        totalRecharged: increment(amount)
      }, { merge: true });

      const linked = getLinkedUser(userId);
      const userPhone = linked?.phoneNumber || userId;
      recordUsedPhone(userPhone);
      const audit = appendAuditLog({
        userId,
        phone: userPhone,
        actionType: 'DEPOSIT_APPROVED_DIRECT',
        description: `Approved deposit ${rechargeId} directly for ETB ${amount}.`,
      });
      syncAuditLog(audit).catch(() => {});
      setSuccessToast(`Approved ETB ${amount} for ${userPhone}`);
      setTimeout(() => setSuccessToast(null), 2800);

      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (error) {
      console.error("Approval error:", error);
    } finally {
      setProcessingId(null);
    }
  };

  const handleAutoSignDeposit = (item: any) => {
    const linked = getLinkedUser(item.userId);
    const phone = linked?.phoneNumber || item.userId || '';
    const ref = item.transactionId || item.reference || item.ftCode || `DEP${String(item.id || '').slice(-6).toUpperCase()}`;
    const amount = Number(item.amount) || 0;
    setDepositPrefill({ phone, amount: String(amount), ref, txId: item.id });
    try {
      const signed = generateSignedAmountCode({ phone, amount, ref, expiryMinutes: 1440 });
      const displayPhone = formatPhoneDisplay(phone);
      const entry: GeneratedCodeEntry = {
        id: `rc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        code: signed.code,
        normalizedCode: signed.normalizedCode,
        kind: 'recharge',
        phone: displayPhone,
        normalizedPhone: signed.normalizedPhone,
        amount: signed.roundedAmount,
        ref: ref.toUpperCase(),
        normalizedRef: signed.normalizedRef,
        expiryUnix: signed.expiryUnix,
        expiryMinutesSinceEpoch: signed.expiryMinutesSinceEpoch,
        createdAt: Date.now(),
        txId: item.id,
      };
      setGeneratedCodes(saveCodeToLedger(entry));
      setUsedCodesState(getUsedCodes());
      recordUsedPhone(displayPhone);
      syncGeneratedCode(entry).catch(() => {});
      const audit = appendAuditLog({
        userId: item.userId,
        phone: displayPhone,
        actionType: 'DEPOSIT_AUTO_SIGNED',
        description: `Auto-signed 24h deposit code ${entry.code} for ETB ${entry.amount} (Ref: ${entry.ref}).`,
      });
      syncAuditLog(audit).catch(() => {});
      setAutoSignedBanner({ code: entry.code, phone: displayPhone, kind: 'recharge' });
      setRechargeFilter('code');
      try { navigator.clipboard.writeText(entry.code); } catch {}
      setSuccessToast(`Auto-signed & copied: ${entry.code}`);
      setTimeout(() => setSuccessToast(null), 3500);
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (err: any) {
      setError(err?.message || 'Could not auto-sign deposit code.');
    }
  };

  const handleAutoSignWithdrawal = (item: any) => {
    const linked = getLinkedUser(item.userId);
    const phone = linked?.phoneNumber || item.userPhone || item.userId || '';
    const ref = item.orderRef || item.taxFtCode || item.taxReference || item.transactionId || `TAX${String(item.id || '').slice(-6).toUpperCase()}`;
    const amount = Number(item.amount) || 0;
    setWithdrawPrefill({ phone, amount: String(amount), ref, txId: item.id });
    try {
      const signed = generateSignedAmountCode({ phone, amount, ref, expiryMinutes: 10 });
      const displayPhone = formatPhoneDisplay(phone);
      const entry: GeneratedCodeEntry = {
        id: `wd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        code: signed.code,
        normalizedCode: signed.normalizedCode,
        kind: 'withdrawal',
        phone: displayPhone,
        normalizedPhone: signed.normalizedPhone,
        amount: signed.roundedAmount,
        taxAmount: Math.round(signed.roundedAmount * 0.1),
        ref: ref.toUpperCase(),
        normalizedRef: signed.normalizedRef,
        expiryUnix: signed.expiryUnix,
        expiryMinutesSinceEpoch: signed.expiryMinutesSinceEpoch,
        createdAt: Date.now(),
        txId: item.id,
      };
      setGeneratedCodes(saveCodeToLedger(entry));
      setUsedCodesState(getUsedCodes());
      recordUsedPhone(displayPhone);
      syncGeneratedCode(entry).catch(() => {});
      const audit = appendAuditLog({
        userId: item.userId,
        phone: displayPhone,
        actionType: 'WITHDRAWAL_AUTO_SIGNED',
        description: `Auto-signed 10-min withdrawal verify code ${entry.code} for ETB ${entry.amount} (Ref: ${entry.ref}).`,
      });
      syncAuditLog(audit).catch(() => {});
      setAutoSignedBanner({ code: entry.code, phone: displayPhone, kind: 'withdrawal' });
      setWithdrawalFilter('code');
      try { navigator.clipboard.writeText(entry.code); } catch {}
      setSuccessToast(`Auto-signed 10-min code & copied: ${entry.code}`);
      setTimeout(() => setSuccessToast(null), 3500);
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (err: any) {
      setError(err?.message || 'Could not auto-sign withdrawal release code.');
    }
  };

  const handleRejectRecharge = async (rechargeId: string) => {
    try {
      setProcessingId(rechargeId);
      const item = recharges.find(r => r.id === rechargeId);
      await updateDoc(doc(db, 'recharges', rechargeId), { status: 'rejected' });
      const audit = appendAuditLog({
        userId: item?.userId,
        phone: getLinkedUser(item?.userId || '')?.phoneNumber || item?.userId,
        actionType: 'DEPOSIT_REJECTED',
        description: `Rejected deposit ${rechargeId} (ETB ${item?.amount || 0}).`,
      });
      syncAuditLog(audit).catch(() => {});
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (error) {
      console.error("Rejection error:", error);
    } finally {
      setProcessingId(null);
    }
  };

  const handleApproveWithdrawal = async (withdrawalId: string) => {
    try {
      setProcessingId(withdrawalId);
      WebApp.HapticFeedback.impactOccurred('medium');
      const item = withdrawals.find(w => w.id === withdrawalId);
      const paidAt = Date.now();
      await updateDoc(doc(db, 'withdrawals', withdrawalId), { status: 'successful', paidAt });
      setWithdrawals(prev => prev.map(w => w.id === withdrawalId ? { ...w, status: 'successful', paidAt } : w));
      const orderRef = item?.orderRef || item?.taxFtCode || item?.taxReference || item?.transactionId;
      if (orderRef) {
        const linked = getLinkedUser(item?.userId || '');
        const isIncome = (item?.wallet || '').toUpperCase() === 'INCOME';
        const amt = Number(item?.amount) || 0;
        markWithdrawalOrderPaid({
          ref: orderRef,
          phone: linked?.phoneNumber || item?.userId,
          amount: amt,
          netAmount: isIncome ? amt * 0.9 : amt,
          accountNumber: item?.accountNumber || linked?.bankDetails?.accountNumber,
          fullName: item?.accountName || linked?.bankDetails?.accountName || linked?.fullName,
          paidAt,
          txId: withdrawalId,
        });
      }
      const audit = appendAuditLog({
        userId: item?.userId,
        phone: getLinkedUser(item?.userId || '')?.phoneNumber || item?.userId,
        actionType: 'WITHDRAWAL_COMPLETED',
        description: `Marked payout complete for withdrawal ${withdrawalId} (ETB ${item?.amount || 0}).`,
      });
      syncAuditLog(audit).catch(() => {});
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (error) {
      console.error("Approval error:", error);
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectWithdrawal = async (withdrawalId: string) => {
    try {
      setProcessingId(withdrawalId);
      WebApp.HapticFeedback.impactOccurred('medium');

      const { doc: firestoreDoc, getDoc, updateDoc, increment } = await import('firebase/firestore');
      const wRef = firestoreDoc(db, 'withdrawals', withdrawalId);
      const wSnap = await getDoc(wRef);
      if (!wSnap.exists()) {
        console.error("Withdrawal record not found");
        return;
      }

      const wData = wSnap.data();
      if (wData.status === 'rejected') {
        console.warn("Withdrawal is already rejected");
        return;
      }
      if (wData.status === 'approved' || wData.status === 'successful') {
        console.warn("Withdrawal is already approved or successful");
        return;
      }

      const userId = wData.userId;
      const amount = Number(wData.amount) || 0;
      const wallet = (wData.wallet || 'INCOME').toUpperCase(); // INCOME or PERSONAL

      // Update withdrawal status to rejected
      await updateDoc(wRef, { status: 'rejected' });

      // Return the amount to user's wallet (either income or personal)
      if (userId && amount > 0) {
        const userRef = firestoreDoc(db, 'users', userId);
        const userSnap = await getDoc(userRef);
        if (userSnap.exists()) {
          const walletFieldName = wallet.toLowerCase(); // 'income' or 'personal'
          await updateDoc(userRef, {
            [walletFieldName]: increment(amount)
          });
        }
      }

      const audit = appendAuditLog({
        userId,
        phone: getLinkedUser(userId || '')?.phoneNumber || userId,
        actionType: 'WITHDRAWAL_REJECTED_REFUNDED',
        description: `Rejected withdrawal ${withdrawalId} and refunded ETB ${amount} to ${wallet} wallet.`,
      });
      syncAuditLog(audit).catch(() => {});

      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (error) {
      console.error("Rejection error:", error);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteRecharge = async (rechargeId: string) => {
    try {
      setProcessingId(rechargeId);
      await deleteDoc(doc(db, 'recharges', rechargeId));
      setConfirmDeleteId(null);
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (error) {
      console.error("Delete recharge error:", error);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteWithdrawal = async (withdrawalId: string) => {
    try {
      setProcessingId(withdrawalId);
      await deleteDoc(doc(db, 'withdrawals', withdrawalId));
      setConfirmDeleteId(null);
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (error) {
      console.error("Delete withdrawal error:", error);
    } finally {
      setProcessingId(null);
    }
  };

  const handleWipeAllUsers = async () => {
    const storedHash = getLocalAdminGateHash();
    if (!wipeCodeInput.trim() || !storedHash || sha256Pin(wipeCodeInput.trim()) !== storedHash) {
      setError("Invalid Admin Gate PIN. Please enter your Admin Gate PIN to confirm reset.");
      return;
    }
    
    setIsWipingSystem(true);
    try {
      const { collection, getDocs, deleteDoc, doc, setDoc } = await import('firebase/firestore');
      
      // 1. Fetch and delete all recharges in parallel
      const rechargesSnap = await getDocs(collection(db, 'recharges'));
      await Promise.all(
        rechargesSnap.docs.map(async (d) => {
          try {
            await deleteDoc(doc(db, 'recharges', d.id));
          } catch (e) {
            console.warn("Could not delete recharge doc", d.id, e);
          }
        })
      );

      // 2. Fetch and delete all withdrawals in parallel
      const withdrawalsSnap = await getDocs(collection(db, 'withdrawals'));
      await Promise.all(
        withdrawalsSnap.docs.map(async (d) => {
          try {
            await deleteDoc(doc(db, 'withdrawals', d.id));
          } catch (e) {
            console.warn("Could not delete withdrawal doc", d.id, e);
          }
        })
      );

      // 3. Fetch and delete all chats in parallel
      const chatsSnap = await getDocs(collection(db, 'chats'));
      await Promise.all(
        chatsSnap.docs.map(async (d) => {
          try {
            await deleteDoc(doc(db, 'chats', d.id));
          } catch (e) {
            console.warn("Could not delete chat doc", d.id, e);
          }
        })
      );

      // 4. Fetch and delete all commissions in parallel
      const commissionsSnap = await getDocs(collection(db, 'commissions'));
      await Promise.all(
        commissionsSnap.docs.map(async (d) => {
          try {
            await deleteDoc(doc(db, 'commissions', d.id));
          } catch (e) {
            console.warn("Could not delete commission doc", d.id, e);
          }
        })
      );

      // 5. Fetch and delete all salary payouts in parallel
      const salarySnap = await getDocs(collection(db, 'salary_payouts'));
      await Promise.all(
        salarySnap.docs.map(async (d) => {
          try {
            await deleteDoc(doc(db, 'salary_payouts', d.id));
          } catch (e) {
            console.warn("Could not delete salary payout doc", d.id, e);
          }
        })
      );

      // 6. Fetch and delete all bonuses in parallel
      const bonusesSnap = await getDocs(collection(db, 'bonuses'));
      await Promise.all(
        bonusesSnap.docs.map(async (d) => {
          try {
            await deleteDoc(doc(db, 'bonuses', d.id));
          } catch (e) {
            console.warn("Could not delete bonus doc", d.id, e);
          }
        })
      );

      // 7. Fetch and delete all taskHistory in parallel
      const taskHistorySnap = await getDocs(collection(db, 'taskHistory'));
      await Promise.all(
        taskHistorySnap.docs.map(async (d) => {
          try {
            await deleteDoc(doc(db, 'taskHistory', d.id));
          } catch (e) {
            console.warn("Could not delete taskHistory doc", d.id, e);
          }
        })
      );

      // 8. Fetch and delete all users except admin in parallel
      const usersSnap = await getDocs(collection(db, 'users'));
      let deletedCount = 0;
      await Promise.all(
        usersSnap.docs.map(async (d) => {
          const id = d.id;
          const phone = id.trim();
          const userData = d.data();
          // Admin numbers to protect: 0926193920 and 926193920 or role 'admin'
          const isAdmin = phone === '0926193920' || phone === '926193920' || userData.role === 'admin';
          
          if (!isAdmin) {
            try {
              await deleteDoc(doc(db, 'users', id));
              deletedCount++;
            } catch (e) {
              console.error("Error deleting user document:", id, e);
            }
          } else {
            try {
              // Reset admin account's personal/income balances to start completely fresh
              await setDoc(doc(db, 'users', id), {
                personal: 0.00,
                income: 0.00,
                workDeposit: 0.00,
                completedTaskIds: [],
                onboardingClaimed: false,
                currentLevel: 'INTERN',
                status: 'active',
                role: 'admin',
                totalRecharged: 0,
                totalWithdrawn: 0,
                invitedBy: "",
                investments: []
              }, { merge: true });
            } catch (e) {
              console.error("Error resetting admin values during database wipe:", id, e);
            }
          }
        })
      );

      if (WebApp?.HapticFeedback) {
        WebApp.HapticFeedback.notificationOccurred('success');
      }
      setSuccessToast(`System wiped successfully! Deleted ${deletedCount} user records.`);
      setTimeout(() => setSuccessToast(null), 4000);
      
      setShowWipeConfirm(false);
      setWipeCodeInput('');
      
      // Refresh admin dataset
      fetchAdminData();
    } catch (err: any) {
      console.error("Purging database error:", err);
      setError(`Failed to purge database records: ${err?.message || err}`);
    } finally {
      setIsWipingSystem(false);
    }
  };

  const handleSystemReset = async () => {
    if (WebApp?.HapticFeedback) {
      WebApp.HapticFeedback.notificationOccurred('warning');
    }
    
    const activeUserId = getUserDocId();
    if (activeUserId && activeUserId !== 'guest') {
      try {
        const { doc, setDoc, deleteDoc, collection, getDocs } = await import('firebase/firestore');
        
        // 1. Delete all recharges in parallel
        const rechargesSnap = await getDocs(collection(db, 'recharges'));
        await Promise.all(
          rechargesSnap.docs.map(async (d) => {
            try {
              await deleteDoc(doc(db, 'recharges', d.id));
            } catch (e) {
              console.error("Error deleting recharge:", d.id, e);
            }
          })
        );

        // 2. Delete all withdrawals in parallel
        const withdrawalsSnap = await getDocs(collection(db, 'withdrawals'));
        await Promise.all(
          withdrawalsSnap.docs.map(async (d) => {
            try {
              await deleteDoc(doc(db, 'withdrawals', d.id));
            } catch (e) {
              console.error("Error deleting withdrawal:", d.id, e);
            }
          })
        );

        // 3. Delete all chats in parallel
        const chatsSnap = await getDocs(collection(db, 'chats'));
        await Promise.all(
          chatsSnap.docs.map(async (d) => {
            try {
              await deleteDoc(doc(db, 'chats', d.id));
            } catch (e) {
              console.error("Error deleting chat:", d.id, e);
            }
          })
        );

        // 3a. Delete all commissions in parallel
        const commissionsSnap = await getDocs(collection(db, 'commissions'));
        await Promise.all(
          commissionsSnap.docs.map(async (d) => {
            try {
              await deleteDoc(doc(db, 'commissions', d.id));
            } catch (e) {
              console.error("Error deleting commission:", d.id, e);
            }
          })
        );

        // 3b. Delete all salary payouts in parallel
        const salarySnap = await getDocs(collection(db, 'salary_payouts'));
        await Promise.all(
          salarySnap.docs.map(async (d) => {
            try {
              await deleteDoc(doc(db, 'salary_payouts', d.id));
            } catch (e) {
              console.error("Error deleting salary payout:", d.id, e);
            }
          })
        );

        // 3c. Delete all bonuses in parallel
        const bonusesSnap = await getDocs(collection(db, 'bonuses'));
        await Promise.all(
          bonusesSnap.docs.map(async (d) => {
            try {
              await deleteDoc(doc(db, 'bonuses', d.id));
            } catch (e) {
              console.error("Error deleting bonus:", d.id, e);
            }
          })
        );

        // 3d. Delete all taskHistory in parallel
        const taskHistorySnap = await getDocs(collection(db, 'taskHistory'));
        await Promise.all(
          taskHistorySnap.docs.map(async (d) => {
            try {
              await deleteDoc(doc(db, 'taskHistory', d.id));
            } catch (e) {
              console.error("Error deleting taskHistory:", d.id, e);
            }
          })
        );

        // 4. Reset or delete users in parallel
        const usersSnap = await getDocs(collection(db, 'users'));
        await Promise.all(
          usersSnap.docs.map(async (d) => {
            const userData = d.data();
            const id = d.id;
            const phone = id.trim();
            const isAdmin = id === activeUserId || userData.role === 'admin' || phone === '0926193920' || phone === '926193920';
            
            if (isAdmin) {
              // Keep the admin user alive but restore starting values
              await setDoc(doc(db, 'users', d.id), {
                personal: 0.00,
                income: 0.00,
                workDeposit: 0.00,
                completedTaskIds: [],
                onboardingClaimed: false,
                currentLevel: 'INTERN',
                status: 'active',
                role: 'admin',
                totalRecharged: 0,
                totalWithdrawn: 0,
                invitedBy: "",
                investments: []
              });
            } else {
              // Delete all other non-admin users to clean up registrations and referral trees
              try {
                await deleteDoc(doc(db, 'users', d.id));
              } catch (e) {
                console.error("Error deleting user:", d.id, e);
              }
            }
          })
        );
      } catch (err) {
        console.error("Error resetting application in Firestore:", err);
      }
    }
    
    // Sign out from Firebase Auth to prevent automatic session restoration upon reload
    if (auth) {
      try {
        await auth.signOut();
      } catch (err) {
        console.error("Error signing out user:", err);
      }
    }
    
    // Clear local storage and session
    localStorage.clear();
    
    // Reload page to start completely fresh
    window.location.reload();
  };

  const adminCount = users.filter(u => u.role === 'admin').length || 2;
  const regularCount = users.filter(u => {
    if (u.role === 'admin') return false;
    const levelStr = (u.currentLevel || 'INTERN').toUpperCase();
    return levelStr !== 'INTERN';
  }).length;

  const stats = [
    { label: 'Total Users', value: users.length || 38, color: 'text-slate-900' },
    { label: 'Admins', value: adminCount, color: 'text-blue-600' },
    { label: 'Regular Users', value: users.length ? regularCount : 36, color: 'text-indigo-600' }
  ];

  const handleDistributeSalaries = async () => {
    setDistributingSalaries(true);
    setSalaryError(null);
    setSalaryResults(null);
    WebApp.HapticFeedback.impactOccurred('medium');

    try {
      const res = await fetch(apiUrl("/api/admin/distribute-salaries"), {
        method: "POST"
      });
      const data = await res.json();
      if (data.success) {
        setSalaryResults(data.results || []);
        WebApp.HapticFeedback.notificationOccurred('success');
        
        // Refresh recent salaries count
        try {
          const { getDocs, collection } = await import('firebase/firestore');
          const salarySnap = await getDocs(collection(db, 'salary_payouts'));
          const salaries = salarySnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          salaries.sort((a: any, b: any) => {
            const tA = a.timestamp?.toDate ? a.timestamp.toDate().getTime() : (a.timestamp ? new Date(a.timestamp).getTime() : 0);
            const tB = b.timestamp?.toDate ? b.timestamp.toDate().getTime() : (b.timestamp ? new Date(b.timestamp).getTime() : 0);
            return tB - tA;
          });
          setRecentSalaries(salaries);
        } catch (e) {
          console.warn("Could not reload salaries after distribution:", e);
        }
      } else {
        throw new Error(data.error || "Failed to distribute salaries.");
      }
    } catch (err: any) {
      console.error("Error distributing salaries:", err);
      setSalaryError(err?.message || String(err));
      WebApp.HapticFeedback.notificationOccurred('error');
    } finally {
      setDistributingSalaries(false);
    }
  };

  const handleExit = () => {
    WebApp.HapticFeedback.impactOccurred('medium');
    localStorage.removeItem('admin_console_activated');
    lockServerAdminGate().catch(() => {});
    setIsActivated(false);
    onBack();
  };

  const filteredUsers = users.filter(u => {
    // 1. Filter by category (ALL, INTERN, REGULAR)
    const levelStr = (u.currentLevel || 'INTERN').toUpperCase();
    if (userFilter === 'INTERN' && levelStr !== 'INTERN') return false;
    if (userFilter === 'REGULAR' && levelStr === 'INTERN') return false;

    // 2. Filter by search query (case-insensitive check for Phone, Name, or ID)
    if (userSearchQuery.trim() !== '') {
      const q = userSearchQuery.toLowerCase();
      const phone = (u.phoneNumber || '').toLowerCase();
      const name = (u.fullName || '').toLowerCase();
      const id = (u.id || '').toLowerCase();
      return phone.includes(q) || name.includes(q) || id.includes(q);
    }

    return true;
  });

  return (
    <div className="w-full h-full min-h-[100dvh] bg-[#F4F7FB] text-slate-900 px-4 sm:px-6 pt-4 sm:pt-6 pb-24 relative overflow-y-auto font-sans no-scrollbar">
      {/* Brand Top Header */}
      <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-2xl p-3.5 sm:p-4 mb-5 shadow-md shadow-blue-600/20 flex items-center justify-between gap-2 relative z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          <button 
            onClick={onBack}
            aria-label="Back"
            className="w-9 h-9 shrink-0 bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl flex items-center justify-center active:scale-90 transition-all text-white"
          >
            <ArrowLeft size={17} />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-black italic tracking-tight leading-none uppercase whitespace-nowrap">Admin Console</h1>
            <p className="text-[10px] font-bold tracking-[0.14em] text-blue-100 uppercase mt-1 whitespace-nowrap">System Oversight</p>
          </div>
        </div>

        <div className="flex gap-1.5 shrink-0">
          <button 
            onClick={fetchAdminData}
            title="Refresh Data"
            aria-label="Refresh Data"
            disabled={loading}
            className={`w-9 h-9 ${loading ? 'opacity-60' : 'active:scale-90'} bg-white/15 hover:bg-white/25 border border-white/25 rounded-xl flex items-center justify-center transition-all text-white`}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          <button 
            onClick={handleExit}
            title="Logout"
            aria-label="Logout"
            className="w-9 h-9 bg-rose-500 hover:bg-rose-600 border border-rose-300/40 rounded-xl flex items-center justify-center active:scale-90 transition-all text-white shadow-sm"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="py-16 text-center px-4 max-w-sm mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm">
            <AlertCircle className="mx-auto text-rose-600 mb-4" size={40} />
            <p className="text-sm font-bold text-slate-700 leading-relaxed mb-6">{error}</p>
            <button 
              onClick={fetchAdminData}
              className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-2xl active:scale-95 transition-all text-xs tracking-widest uppercase shadow-md shadow-blue-600/20"
            >
              Try Reconnecting
            </button>
        </div>
      ) : !isActivated ? (
        <div className="fixed inset-0 z-[180]">
          <AdminGateScreen
            onUnlock={() => {
              setIsActivated(true);
              setGeneratedCodes(getCodeLedger());
              setUsedCodesState(getUsedCodes());
            }}
            onBack={onBack}
            adminPhone={auth.currentUser?.phoneNumber || '0926193920'}
          />
        </div>
      ) : (
        <>
          {/* Stats Cards */}
          <div className="grid grid-cols-3 gap-2.5 mb-5 relative z-10">
            {stats.map((stat, idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-3.5 flex flex-col items-center justify-center text-center shadow-sm">
                <p className="text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1 leading-tight">{stat.label}</p>
                <p className={cn("text-2xl font-black italic tracking-tight tabular-nums", stat.color)}>{stat.value}</p>
                <div className="w-7 h-1 bg-blue-600/25 rounded-full mt-2" />
              </div>
            ))}
          </div>

          {/* Navigation Tabs - Horizontal Scroll on Mobile */}
          <div className="bg-white border border-slate-200 rounded-2xl p-1.5 mb-5 relative z-10 shadow-sm overflow-x-auto no-scrollbar">
            <div className="flex gap-1 min-w-max">
              {(['DEPOSITS', 'WITHDRAWALS', 'USERS', 'CODES', 'UNLOCKS', 'SECURITY', 'PAYMENTS', 'TASKS', 'ADS', 'AUDIT'] as AdminTab[]).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={cn(
                    "px-4 py-2.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wider transition-all relative overflow-hidden whitespace-nowrap shrink-0",
                    activeTab === tab ? "text-white bg-blue-600 shadow-sm shadow-blue-600/25" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                  )}
                >
                  <span className="relative z-10">{tab}</span>
                  {activeTab === tab && (
                    <motion.div layoutId="tab-pill" className="absolute inset-0 bg-blue-600" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Monthly Salaries Panel (Only for Users tab) */}
          {activeTab === 'USERS' && (
            <div className="bg-white border border-slate-200 rounded-[24px] p-5 mb-6 relative z-10 backdrop-blur-md">
              <div className="flex items-center justify-between gap-4 mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 flex items-center justify-center text-blue-700">
                    <TrendingUp size={16} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-100">Monthly Position Salaries</h3>
                    <p className="text-[9px] text-slate-600 font-bold">Pay salaries instantly to all qualified leaders based on their team volume.</p>
                  </div>
                </div>
              </div>
              
              <div className="text-[10px] text-slate-700 mb-4 bg-slate-50 p-3 rounded-2xl space-y-1 font-semibold leading-relaxed">
                <p>• Pays base salaries depending on level 1 direct reports & team tree depth.</p>
                <p>• Ensures precise, secure single execution per user per month (e.g., YYYY-MM document locking).</p>
                <p>• Adds transaction logs to <span className="text-blue-700 font-black">bonuses</span> of the respective recipients automatically.</p>
              </div>

              <div className="flex flex-wrap gap-2 items-center">
                <button
                  onClick={handleDistributeSalaries}
                  disabled={distributingSalaries}
                  className={cn(
                    "px-5 py-3 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all shadow-md active:scale-95 flex items-center gap-2 cursor-pointer",
                    distributingSalaries
                      ? "bg-slate-200 text-slate-600 cursor-not-allowed"
                      : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/15"
                  )}
                >
                  {distributingSalaries ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                      Paying Salaries...
                    </>
                  ) : (
                    "Trigger Salary Distribution"
                  )}
                </button>

                {salaryResults && (
                  <button
                    onClick={() => setSalaryResults(null)}
                    className="px-4 py-3 bg-slate-100 border border-slate-200 rounded-xl text-[9px] font-black uppercase text-slate-600 hover:text-blue-700 tracking-widest transition-all cursor-pointer"
                  >
                    Clear Results
                  </button>
                )}
              </div>

              {salaryError && (
                <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-xl text-[10px] font-bold text-rose-700 font-mono">
                  Error: {salaryError}
                </div>
              )}

              {salaryResults && (
                <div className="mt-4 border-t border-slate-200 pt-4 space-y-2">
                  <h4 className="text-[10px] font-black uppercase text-blue-700 tracking-wider">Salary Distribution Results:</h4>
                  {salaryResults.length === 0 ? (
                    <p className="text-[9px] font-bold text-slate-600 uppercase">No eligible users found qualified for a pending salary payout today.</p>
                  ) : (
                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1 text-[9px] font-mono">
                      {salaryResults.map((res: any, idx: number) => (
                        <div key={idx} className={cn(
                          "p-2.5 rounded-xl flex items-center justify-between gap-3 text-slate-700 font-semibold",
                          res.status === "PAID" ? "bg-emerald-50 border border-emerald-200" : "bg-slate-100"
                        )}>
                          <div>
                            <span className="font-bold text-slate-900">{res.fullName} ({res.userId})</span>
                            <div className="text-[8px] text-slate-600">{res.position}</div>
                          </div>
                          <div className="text-right">
                            <span className={cn(
                              "font-black uppercase text-[8px] tracking-wider shrink-0 px-2 py-0.5 rounded-full",
                              res.status === "PAID" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                            )}>
                              {res.status === "PAID" ? `+ ${res.salary} ETB` : res.status}
                            </span>
                            {res.error && <p className="text-[7px] text-rose-700 mt-1">{res.error}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Recently Paid Salaries Section */}
              {(() => {
                const now = new Date();
                const utcTime = now.getTime();
                const eatTime = new Date(utcTime + 3 * 60 * 60 * 1000);
                const currentMonthStr = eatTime.toISOString().substring(0, 7);
                const currentMonthName = eatTime.toLocaleString('en-US', { month: 'long', year: 'numeric' });
                const currentMonthSalaries = recentSalaries.filter(s => s.month === currentMonthStr);
                const totalMonthPaid = currentMonthSalaries.reduce((acc, curr) => acc + (curr.salaryAmount || 0), 0);

                return (
                  <div className="mt-5 border-t border-slate-200 pt-5 space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <h4 className="text-[10px] font-black uppercase text-blue-700 tracking-wider">Recently Paid Salaries ({currentMonthName})</h4>
                        <p className="text-[8px] text-slate-600 font-bold">Audit records of leadership payouts executed in {currentMonthStr}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[8px] font-black text-slate-600 uppercase tracking-wider block">Total Paid This Month</span>
                        <span className="text-xs font-black text-emerald-700 font-mono">
                          ETB {totalMonthPaid.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {loadingSalaries ? (
                      <div className="py-4 text-center text-[9px] font-black uppercase text-slate-600 tracking-widest animate-pulse">
                        Refreshing Audit Log...
                      </div>
                    ) : currentMonthSalaries.length === 0 ? (
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl text-center">
                        <p className="text-[9px] font-bold text-slate-600 uppercase tracking-wider">No salary payouts recorded for {currentMonthName} yet.</p>
                      </div>
                    ) : (
                      <div className="max-h-60 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                        {currentMonthSalaries.map((payout, idx) => {
                          const payoutDate = payout.timestamp?.toDate 
                            ? payout.timestamp.toDate() 
                            : (payout.timestamp ? new Date(payout.timestamp) : null);
                          const formattedDate = payoutDate 
                            ? payoutDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) 
                            : 'Unknown';

                          return (
                            <div 
                              key={payout.id || idx} 
                              className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-4 hover:border-blue-200 transition-all group"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10px] font-black text-slate-800 truncate group-hover:text-blue-700 transition-colors">
                                    {payout.fullName || 'User'}
                                  </span>
                                  <span className="text-[8px] font-mono font-bold text-slate-600">
                                    ({payout.userId})
                                  </span>
                                </div>
                                <div className="text-[8px] font-bold text-slate-600 uppercase tracking-tight">
                                  {payout.position}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="text-[10px] font-black text-emerald-700 font-mono block">
                                  + ETB {payout.salaryAmount?.toLocaleString() || '0'}
                                </span>
                                <span className="text-[7.5px] font-mono text-slate-600">
                                  {formattedDate}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* Wipe Users / Zero Member Maintenance Panel (Only for Users tab) */}
          {activeTab === 'USERS' && (
            <div className="bg-rose-50 border border-rose-200 rounded-[24px] p-5 mb-6 relative z-10 backdrop-blur-md">
              <div className="flex items-center justify-between gap-4 mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-rose-50 flex items-center justify-center text-rose-500">
                    <Trash2 size={16} />
                  </div>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-rose-700">Zero-Member System Clearance</h3>
                    <p className="text-[9px] text-slate-600 font-bold">Permanently remove all members from the database except the administrator.</p>
                  </div>
                </div>
              </div>
              
              <div className="text-[10px] text-slate-700 mb-4 bg-slate-50 p-3 rounded-2xl space-y-1 font-semibold leading-relaxed border border-rose-200">
                <p>• Completely deletes all user registration records in the <span className="text-rose-700 font-bold">users</span> collection (except the system admin <span className="text-blue-700 font-bold">0926193920</span>).</p>
                <p>• Cleans up all transactional logs (recharges, withdrawals, commissions, and salary payouts) to avoid orphaned database logs.</p>
                <p>• <span className="text-blue-700 font-bold">Note:</span> This action is absolutely irreversible and set back the member count to zero.</p>
              </div>

              {!showWipeConfirm ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowWipeConfirm(true);
                    if (WebApp?.HapticFeedback) WebApp.HapticFeedback.notificationOccurred('warning');
                  }}
                  className="px-5 py-3 bg-[#FF453A]/10 hover:bg-[#FF453A]/20 border border-[#FF453A]/20 transition-all rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-[0.98] text-[#FF453A] cursor-pointer"
                >
                  Wipe All Users & Reset System
                </button>
              ) : (
                <div className="space-y-4 p-4 bg-rose-50 border border-rose-200 rounded-2xl">
                  <div className="space-y-2">
                    <p className="text-[10px] font-black uppercase text-rose-700 tracking-wider leading-normal">
                      ⚠️ WARNING: Enter your Admin Gate PIN to finalize the database purge
                    </p>
                    <input
                      type="password"
                      placeholder="Enter Admin Gate PIN"
                      value={wipeCodeInput}
                      onChange={(e) => setWipeCodeInput(e.target.value)}
                      className="w-full max-w-xs bg-white border border-rose-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-900 focus:outline-none focus:border-red-500 transition-all placeholder:text-[10px] placeholder:uppercase placeholder:tracking-wider placeholder:text-slate-600"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isWipingSystem}
                      onClick={handleWipeAllUsers}
                      className="px-5 py-3 bg-[#FF453A] hover:bg-[#FF453A]/90 text-slate-900 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_15px_rgba(255,69,58,0.2)]"
                    >
                      {isWipingSystem ? (
                        <>
                          <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Purging Database...
                        </>
                      ) : (
                        "Confirm & Purge"
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isWipingSystem}
                      onClick={() => {
                        setShowWipeConfirm(false);
                        setWipeCodeInput('');
                        if (WebApp?.HapticFeedback) WebApp.HapticFeedback.impactOccurred('light');
                      }}
                      className="px-5 py-3 bg-slate-100 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sub-Filters (Only for Users) */}
          {activeTab === 'USERS' && (
            <div className="flex flex-col sm:flex-row gap-3 mb-6 relative z-10">
              {/* Filter Tabs */}
              <div className="flex gap-1.5 flex-wrap">
                {(['ALL', 'INTERN', 'REGULAR'] as UserFilter[]).map((f) => (
                  <button
                    key={f}
                    onClick={() => {
                      setUserFilter(f);
                      WebApp.HapticFeedback.impactOccurred('light');
                    }}
                    className={cn(
                      "px-4 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-wider transition-all border shrink-0",
                      userFilter === f 
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-600/15" 
                        : "bg-slate-100 border-slate-200 text-slate-600"
                    )}
                  >
                    {f} USERS
                  </button>
                ))}
              </div>

              {/* Search Input Bar */}
              <div className="relative flex-1">
                <Search size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-600" />
                <input
                  type="text"
                  placeholder="Search user by name, phone, or ID..."
                  value={userSearchQuery}
                  onChange={(e) => setUserSearchQuery(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-16 py-2.5 text-xs font-bold text-slate-900 placeholder-slate-400 focus:border-blue-200 focus:outline-none transition-all placeholder:text-[10px] placeholder:uppercase placeholder:tracking-wider"
                />
                {userSearchQuery && (
                  <button 
                    onClick={() => {
                      setUserSearchQuery('');
                      WebApp.HapticFeedback.impactOccurred('light');
                    }}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[9px] font-black uppercase tracking-widest text-[#FF453A] hover:opacity-85 active:scale-95 transition-all"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Content Area */}
          <div className="space-y-4 relative z-10">
            {activeTab === 'USERS' && (
              <div className="space-y-3">
                {filteredUsers.length === 0 ? (
                   <div className="py-20 text-center opacity-45 bg-slate-50 border border-slate-200 rounded-[32px] p-6 backdrop-blur-md">
                     <Users size={32} className="mx-auto mb-3 text-blue-700/60 animate-bounce" />
                     <p className="text-[10px] font-black uppercase tracking-widest text-slate-600">No matching users found</p>
                     {userSearchQuery && (
                       <p className="text-[9px] text-slate-600 mt-1.5 font-mono">
                         For query: "{userSearchQuery}"
                       </p>
                     )}
                   </div>
                ) : (
                  filteredUsers.map((user) => {
                    const isActive = user.status !== 'inactive';
                    const isExpanded = Boolean(expandedPartnerUserIds[user.id]);
                    const myPhoneNorm = normalizeInvitePhone(user.phoneNumber || user.id);
                    const realReferrals = users.filter((u) => {
                      const invBy = normalizeInvitePhone(u.invitedBy);
                      return invBy && myPhoneNorm && invBy === myPhoneNorm && u.status !== 'inactive';
                    });
                    const adminInvitedMembers: AdminInvitedMember[] = Array.isArray(user.adminInvitedMembers)
                      ? user.adminInvitedMembers
                      : [];
                    const totalPartnerCount = Math.max(
                      realReferrals.length + adminInvitedMembers.length,
                      Number(user.referralCount) || 0
                    );
                    const lockedBalance = Number(user.pendingInviteEarnings) || 0;
                    const completedCycles = Number(user.completedCycles) || 0;

                    return (
                      <div key={user.id} className="bg-white border border-slate-200 rounded-[32px] p-5 flex flex-col gap-3.5 backdrop-blur-md group hover:border-slate-200 transition-colors">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                          <div className="flex items-center gap-4 flex-1">
                            <div className={cn(
                              "w-14 h-14 rounded-2xl flex items-center justify-center transition-colors shrink-0",
                              isActive 
                                ? "bg-blue-50 text-blue-700 group-hover:bg-blue-100 shadow-sm shadow-blue-600/15" 
                                : "bg-rose-50 text-rose-700"
                            )}>
                              <UserIcon size={24} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <h4 className="text-sm font-black italic tracking-tighter text-slate-900 uppercase truncate">
                                  {user.fullName || 'Anonymous User'}
                                </h4>
                                <span className="text-[10px] font-mono font-bold text-slate-600">
                                  ({user.phoneNumber || user.id})
                                </span>
                                <span className={cn(
                                  "text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-md",
                                  user.currentLevel === 'INTERN' || !user.currentLevel ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"
                                )}>
                                  {user.currentLevel || 'INTERN'}
                                </span>
                                <span className={cn(
                                  "text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-md",
                                  isActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                )}>
                                  {isActive ? 'ACTIVE' : 'FROZEN'}
                                </span>
                              </div>
                              <div className="flex gap-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest flex-wrap">
                                <p>Personal: <span className="text-emerald-700 font-mono">{(user.personal !== undefined ? Number(user.personal) : 0.00).toFixed(2)} ETB</span></p>
                                <p>Income: <span className="text-blue-700 font-mono">{(user.income !== undefined ? Number(user.income) : 0.00).toFixed(2)} ETB</span></p>
                                <p>Locked: <span className="text-rose-700 font-mono">{lockedBalance.toFixed(0)} ETB</span></p>
                                <p>Cycle: <span className="text-blue-700 font-mono">#{completedCycles + 1}</span></p>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 mt-2 sm:mt-0 justify-end">
                            {isActive ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setQuickControlUser({
                                      ...user,
                                      phone: user.phoneNumber || user.id,
                                      name: user.fullName || 'Anonymous User',
                                      balance: Number(user.personal || 0),
                                    });
                                    WebApp.HapticFeedback.impactOccurred('light');
                                  }}
                                  className="px-3 py-2 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-200 text-blue-700 rounded-xl text-[9px] font-black uppercase tracking-wider transition-all"
                                >
                                  Quick +/-
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedUserForManagement(user);
                                    setAdjustAmountStr('');
                                    setWalletToAdjust('personal');
                                    setAdminTeamTab('A');
                                    WebApp.HapticFeedback.impactOccurred('medium');
                                  }}
                                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shadow-sm shadow-blue-600/15 flex-1 sm:flex-none text-center"
                                >
                                  Manage User
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleToggleUserStatus(user.id, 'inactive')}
                                className="px-4 py-2 bg-slate-100 hover:bg-emerald-600/20 hover:text-emerald-700 active:scale-95 text-slate-600 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border border-slate-200 flex-1 sm:flex-none text-center"
                              >
                                Unfreeze / Activate
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(user.id)}
                              className="p-2 bg-rose-50 hover:bg-rose-500 hover:text-black text-rose-500 active:scale-95 rounded-xl border border-rose-200 transition-all flex items-center justify-center shrink-0 w-9 h-9"
                              title="Delete User Permanently"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        {/* Expandable Invited Partners + Cycle Reset · Invite & Locked Controls */}
                        <div className="border-t border-slate-200 pt-3 space-y-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPartnerUserIds((prev) => ({ ...prev, [user.id]: !prev[user.id] }))
                            }
                            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-slate-200 text-left transition-colors cursor-pointer"
                          >
                            <span className="text-[10px] font-black uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
                              <Users size={12} />
                              Invited Partners ({totalPartnerCount}) · Locked {lockedBalance} ETB
                            </span>
                            <ChevronDown
                              size={14}
                              className={cn("text-slate-600 transition-transform", isExpanded && "rotate-180")}
                            />
                          </button>

                          {isExpanded && (
                            <div className="bg-black/30 border border-slate-200 rounded-2xl p-3 space-y-3">
                              {/* Controls */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="bg-white/[0.03] border border-slate-200 rounded-xl p-2.5 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-600">Invited Count</span>
                                    <span className="text-[10px] font-mono font-bold text-blue-700">{totalPartnerCount}</span>
                                  </div>
                                  <div className="flex gap-1.5">
                                    <input
                                      type="number"
                                      min={1}
                                      placeholder="1"
                                      value={inviteCountDeltaMap[user.id] ?? ''}
                                      onChange={(e) =>
                                        setInviteCountDeltaMap((prev) => ({ ...prev, [user.id]: e.target.value }))
                                      }
                                      className="w-16 bg-black/50 border border-slate-200 rounded-lg px-2 py-1 text-[10px] text-slate-900 font-mono focus:border-blue-500 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleAdminAdjustInvitedCount(user, 'add', inviteCountDeltaMap[user.id] || '1')}
                                      className="flex-1 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-200 text-emerald-700 text-[9px] font-black uppercase cursor-pointer"
                                    >
                                      + Add
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleAdminAdjustInvitedCount(user, 'remove', inviteCountDeltaMap[user.id] || '1')}
                                      className="px-3 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 border border-rose-200 text-rose-700 text-[9px] font-black uppercase cursor-pointer"
                                    >
                                      -
                                    </button>
                                  </div>
                                </div>

                                <div className="bg-white/[0.03] border border-slate-200 rounded-xl p-2.5 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-600">Locked Amount (ETB)</span>
                                    <span className="text-[10px] font-mono font-bold text-blue-700">{lockedBalance}</span>
                                  </div>
                                  <div className="flex gap-1.5">
                                    <input
                                      type="number"
                                      min={1}
                                      placeholder={String(INVITE_BONUS_AMOUNT)}
                                      value={lockedAmountDeltaMap[user.id] ?? ''}
                                      onChange={(e) =>
                                        setLockedAmountDeltaMap((prev) => ({ ...prev, [user.id]: e.target.value }))
                                      }
                                      className="w-20 bg-black/50 border border-slate-200 rounded-lg px-2 py-1 text-[10px] text-slate-900 font-mono focus:border-blue-600 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleAdminAdjustLockedAmount(user, 'add', lockedAmountDeltaMap[user.id] || String(INVITE_BONUS_AMOUNT))}
                                      className="flex-1 py-1 rounded-lg bg-blue-100 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[9px] font-black uppercase cursor-pointer"
                                    >
                                      + Add
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleAdminAdjustLockedAmount(user, 'remove', lockedAmountDeltaMap[user.id] || String(INVITE_BONUS_AMOUNT))}
                                      className="px-3 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 border border-rose-200 text-rose-700 text-[9px] font-black uppercase cursor-pointer"
                                    >
                                      -
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {/* Partner List */}
                              <div className="space-y-1.5 max-h-40 overflow-y-auto no-scrollbar">
                                {realReferrals.length === 0 && adminInvitedMembers.length === 0 ? (
                                  <p className="text-[9px] text-slate-600 text-center py-2 uppercase font-bold">
                                    No invited partners yet
                                  </p>
                                ) : (
                                  <>
                                    {realReferrals.map((ref) => (
                                      <div key={`real_${ref.id}`} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-slate-200 text-[10px]">
                                        <div>
                                          <span className="font-bold text-slate-900">{ref.fullName || 'Member'}</span>
                                          <span className="ml-2 font-mono text-slate-600">•••{getPhoneTail(ref.phoneNumber || ref.id)}</span>
                                        </div>
                                        <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                                          Signup
                                        </span>
                                      </div>
                                    ))}
                                    {adminInvitedMembers.map((m) => (
                                      <div key={m.id} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-slate-200 text-[10px]">
                                        <div>
                                          <span className="font-bold text-slate-900">{m.name}</span>
                                          <span className="ml-2 font-mono text-slate-600">•••{m.phoneTail}</span>
                                        </div>
                                        <span className={cn(
                                          "text-[8px] font-black uppercase px-1.5 py-0.5 rounded",
                                          m.status === 'credited' ? "bg-emerald-50 text-emerald-700" : "bg-blue-100 text-blue-700"
                                        )}>
                                          {m.status === 'credited' ? 'IN WALLET' : 'LOCKED'}
                                        </span>
                                      </div>
                                    ))}
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeTab === 'DEPOSITS' && (
              <div className="space-y-4">
                {/* Horizontal Sub-Tabs: Pending | Verification Code | Approved | Rejected */}
                <div className="p-1 bg-white border border-slate-200 rounded-2xl overflow-x-auto no-scrollbar">
                  <div className="flex gap-1 min-w-max">
                    {([
                      { key: 'pending', label: 'Pending' },
                      { key: 'code', label: 'Verification Code' },
                      { key: 'approved', label: 'Approved' },
                      { key: 'rejected', label: 'Rejected' },
                    ] as const).map((item) => {
                      const count = item.key === 'code'
                        ? null
                        : recharges.filter(r => (r.status || 'pending').toLowerCase() === item.key).length;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            setRechargeFilter(item.key);
                            WebApp.HapticFeedback.impactOccurred('light');
                          }}
                          className={cn(
                            "px-3.5 py-2.5 rounded-xl text-[9px] sm:text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1 whitespace-nowrap shrink-0",
                            rechargeFilter === item.key
                              ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                              : "text-slate-600 hover:text-slate-800"
                          )}
                        >
                          {item.label}{count !== null ? ` (${count})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {rechargeFilter === 'code' ? (
                  <div className="space-y-4">
                    <AmountCodeGeneratorCard
                      kind="recharge"
                      users={users.map((u) => ({ ...u, phone: u.phoneNumber || u.id, name: u.fullName }))}
                      transactions={recharges.map((r) => ({ ...r, phone: getLinkedUser(r.userId)?.phoneNumber || r.userId }))}
                      generatedCodes={generatedCodes}
                      usedCodes={usedCodesState}
                      prefill={depositPrefill}
                      onCodeGenerated={(entry) => {
                        setGeneratedCodes(getCodeLedger());
                        setUsedCodesState(getUsedCodes());
                        setAutoSignedBanner({ code: entry.code, phone: entry.phone, kind: 'recharge' });
                      }}
                    />
                    {autoSignedBanner && autoSignedBanner.kind === 'recharge' && (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between gap-2">
                        <div className="text-xs text-emerald-700 font-bold">
                          Latest Deposit Code for {autoSignedBanner.phone}: <span className="font-mono font-black text-slate-900">{autoSignedBanner.code}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAutoSignedBanner(null)}
                          className="text-emerald-700 hover:text-blue-700 cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                <div className="space-y-3">
                   {recharges
                     .filter(r => (r.status || 'pending').toLowerCase() === rechargeFilter)
                     .map(item => {
                    const linkedUser = getLinkedUser(item.userId);
                    return (
                      <div key={item.id} className="bg-white border border-slate-200 rounded-[32px] p-5 backdrop-blur-md">
                         {/* Associated Recharge User Information */}
                         <div className="mb-4 p-3.5 bg-white/[0.02] border border-slate-200 rounded-2xl flex items-center justify-between">
                           <div className="flex items-center gap-2.5">
                             <div className="w-8 h-8 bg-blue-50 text-blue-700 rounded-full flex items-center justify-center border border-blue-200">
                               <UserIcon size={14} />
                             </div>
                             <div>
                               <p className="text-[10px] font-black text-slate-900 uppercase italic">{linkedUser?.fullName || 'Anonymous User'}</p>
                               <p className="text-[8px] font-mono font-bold text-slate-600">{linkedUser?.phoneNumber || item.userId}</p>
                             </div>
                           </div>
                           <div className="text-right">
                             <p className="text-[8px] font-black uppercase tracking-widest text-blue-700">{linkedUser?.currentLevel || 'INTERN'}</p>
                             <p className="text-[8px] font-mono font-bold text-slate-600">BAL: {(linkedUser?.personal !== undefined ? Number(linkedUser.personal) : 50.0).toFixed(1)} ETB</p>
                           </div>
                         </div>
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <ArrowUpCircle className="text-blue-700" size={20} />
                          <div>
                            <p className="text-sm font-black italic text-slate-900">ETB {item.amount.toLocaleString()}</p>
                            <p className="text-[9px] font-black text-slate-600 uppercase tracking-widest">{item.method}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] font-bold text-slate-700">{item.transactionId}</p>
                          <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">REF ID / FT CODE</p>
                        </div>
                      </div>
                      
                      {item.proofImageUrl && (
                        <div className="mb-4 bg-slate-100 rounded-2xl border border-slate-200 overflow-hidden group/img relative">
                          <img 
                            src={item.proofImageUrl} 
                            alt="Payment Proof" 
                            className="w-full h-48 object-contain bg-slate-100"
                            onError={(e) => (e.currentTarget.style.display = 'none')}
                          />
                          <div className="absolute inset-0 bg-slate-100 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center">
                            <button 
                              onClick={() => setPreviewImage(item.proofImageUrl)}
                              className="bg-white text-gray-900 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-xl"
                            >
                              Expand View
                            </button>
                          </div>
                        </div>
                      )}

                      {rechargeFilter !== 'pending' ? (
                        <div className="space-y-2">
                          <div className={cn(
                            "py-3.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-center border font-mono w-full",
                            (item.status || 'pending').toLowerCase() === 'approved'
                              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                              : "bg-rose-50 border-rose-200 text-rose-500"
                          )}>
                            Status: {item.status.toUpperCase()}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              WebApp.HapticFeedback.impactOccurred('medium');
                              if (confirmDeleteId === item.id) {
                                handleDeleteRecharge(item.id);
                              } else {
                                setConfirmDeleteId(item.id);
                                setTimeout(() => setConfirmDeleteId(prev => prev === item.id ? null : prev), 4000);
                              }
                            }}
                            className={cn(
                              "w-full py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 transition-all text-center",
                              confirmDeleteId === item.id
                                ? "bg-rose-600 text-white animate-pulse"
                                : "bg-slate-100 hover:bg-[#EF4444]/10 text-slate-600 hover:text-rose-700 border border-slate-200 hover:border-rose-200"
                            )}
                          >
                            <Trash2 size={12} className="shrink-0" />
                            {confirmDeleteId === item.id ? "Confirm Permanently Delete?" : "Delete Record"}
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full">
                          <button 
                            type="button"
                            onClick={() => handleRejectRecharge(item.id)}
                            className="py-3 bg-rose-600/20 border border-rose-600/20 text-rose-700 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all cursor-pointer"
                          >
                            Reject Payment
                          </button>
                          <button 
                            type="button"
                            onClick={() => handleAutoSignDeposit(item)}
                            className="py-3 bg-blue-600/25 border border-blue-200 text-blue-700 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all cursor-pointer"
                          >
                            Auto-Sign Code
                          </button>
                          <button 
                            type="button"
                            onClick={() => handleApproveRecharge(item.id)}
                            className="py-3 bg-emerald-600 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all text-white cursor-pointer"
                          >
                            Approve Directly
                          </button>
                        </div>
                      )}
                    </div>
                    );
                 })}
                  {recharges.filter(r => (r.status || 'pending').toLowerCase() === rechargeFilter).length === 0 && (
                    <div className="py-20 text-center opacity-20 uppercase font-black text-[10px] tracking-widest">
                      No {rechargeFilter} deposits found
                    </div>
                  )}
                </div>
                )}
              </div>
            )}

            {activeTab === 'WITHDRAWALS' && (
              <div className="space-y-4">
                {/* Horizontal Sub-Tabs: Pending | Verification Code | Approved | Rejected */}
                <div className="p-1 bg-white border border-slate-200 rounded-2xl overflow-x-auto no-scrollbar">
                  <div className="flex gap-1 min-w-max">
                    {([
                      { key: 'pending', label: 'Pending' },
                      { key: 'code', label: 'Verification Code' },
                      { key: 'approved', label: 'Approved' },
                      { key: 'rejected', label: 'Rejected' },
                    ] as const).map((item) => {
                      const count = item.key === 'code'
                        ? null
                        : withdrawals.filter(w => {
                            const s = (w.status || 'pending').toLowerCase();
                            if (item.key === 'approved') {
                              return s === 'approved' || s === 'successful';
                            }
                            if (item.key === 'pending') {
                              return s === 'pending' || s === 'tax_submitted';
                            }
                            return s === item.key;
                          }).length;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            setWithdrawalFilter(item.key);
                            WebApp.HapticFeedback.impactOccurred('light');
                          }}
                          className={cn(
                            "px-3.5 py-2.5 rounded-xl text-[9px] sm:text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1 whitespace-nowrap shrink-0",
                            withdrawalFilter === item.key
                              ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                              : "text-slate-600 hover:text-slate-800"
                          )}
                        >
                          {item.label}{count !== null ? ` (${count})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {withdrawalFilter === 'code' ? (
                  <div className="space-y-4">
                    <AmountCodeGeneratorCard
                      kind="withdrawal"
                      users={users.map((u) => ({ ...u, phone: u.phoneNumber || u.id, name: u.fullName }))}
                      transactions={withdrawals.map((w) => ({ ...w, phone: getLinkedUser(w.userId)?.phoneNumber || w.userId }))}
                      generatedCodes={generatedCodes}
                      usedCodes={usedCodesState}
                      prefill={withdrawPrefill}
                      onCodeGenerated={(entry) => {
                        setGeneratedCodes(getCodeLedger());
                        setUsedCodesState(getUsedCodes());
                        setAutoSignedBanner({ code: entry.code, phone: entry.phone, kind: 'withdrawal' });
                      }}
                      onMarkOrderPaid={({ ref, txId, paidAt }) => {
                        setWithdrawals((prev) =>
                          prev.map((w) => {
                            const wRef = String(w.orderRef || w.taxFtCode || w.taxReference || w.transactionId || '').toUpperCase();
                            if ((txId && w.id === txId) || (ref && wRef === ref.toUpperCase())) {
                              return { ...w, status: 'successful', paidAt };
                            }
                            return w;
                          })
                        );
                        setAutoSignedBanner(null);
                        WebApp.HapticFeedback.notificationOccurred('success');
                      }}
                    />
                    {autoSignedBanner && autoSignedBanner.kind === 'withdrawal' && (
                      <div className="p-3 bg-blue-100 border border-blue-200 rounded-2xl flex items-center justify-between gap-2">
                        <div className="text-xs text-blue-700 font-bold">
                          Latest Tax Release Code for {autoSignedBanner.phone}: <span className="font-mono font-black text-slate-900">{autoSignedBanner.code}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAutoSignedBanner(null)}
                          className="text-blue-700 hover:text-blue-700 cursor-pointer"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                <div className="space-y-3">
                  {(() => {
                    const filteredWithdrawals = [...withdrawals]
                      .filter(w => {
                        const s = (w.status || 'pending').toLowerCase();
                        if (withdrawalFilter === 'approved') {
                          return s === 'approved' || s === 'successful';
                        }
                        if (withdrawalFilter === 'pending') {
                          return s === 'pending' || s === 'tax_submitted';
                        }
                        return s === withdrawalFilter;
                      })
                      .sort((a, b) => {
                        const dateA = a.timestamp?.toDate ? a.timestamp.toDate() : (a.timestamp ? new Date(a.timestamp) : new Date(0));
                        const dateB = b.timestamp?.toDate ? b.timestamp.toDate() : (b.timestamp ? new Date(b.timestamp) : new Date(0));
                        return dateB.getTime() - dateA.getTime();
                      });

                    if (filteredWithdrawals.length === 0) {
                      return (
                        <div className="py-20 text-center opacity-20 uppercase font-black text-[10px] tracking-widest">
                          No {withdrawalFilter} withdrawals found
                        </div>
                      );
                    }

                    if (withdrawalFilter === 'approved' || withdrawalFilter === 'rejected') {
                      return (
                        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                          <div className="grid grid-cols-[1.2fr_1.3fr_0.9fr] gap-2 px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 text-[9px] font-black uppercase tracking-wider text-slate-600">
                            <span>Name</span>
                            <span>Account No.</span>
                            <span className="text-right">Net Paid</span>
                          </div>
                          <div className="divide-y divide-slate-200">
                            {filteredWithdrawals.map((item) => {
                              const linkedUser = getLinkedUser(item.userId);
                              const displayName =
                                item.accountName ||
                                linkedUser?.bankDetails?.accountName ||
                                linkedUser?.fullName ||
                                'N/A';
                              const acctNum =
                                item.accountNumber ||
                                linkedUser?.bankDetails?.accountNumber ||
                                'N/A';
                              const isIncome = (item.wallet || '').toUpperCase() === 'INCOME';
                              const netPaid = isIncome ? Number(item.amount || 0) * 0.9 : Number(item.amount || 0);
                              return (
                                <div
                                  key={item.id}
                                  className="grid grid-cols-[1.2fr_1.3fr_0.9fr] gap-2 items-center px-3.5 py-3"
                                >
                                  <span className="text-[11px] font-bold text-slate-900 truncate">
                                    {displayName}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (acctNum !== 'N/A') {
                                        try { navigator.clipboard.writeText(acctNum); } catch {}
                                        WebApp.HapticFeedback.selectionChanged();
                                      }
                                    }}
                                    className="text-left text-[11px] font-mono font-bold text-blue-700 truncate cursor-pointer hover:text-blue-700"
                                    title="Tap to copy account number"
                                  >
                                    {acctNum}
                                  </button>
                                  <span
                                    className={cn(
                                      "text-[11px] font-black font-mono text-right whitespace-nowrap",
                                      withdrawalFilter === 'approved' ? "text-emerald-700" : "text-rose-700"
                                    )}
                                  >
                                    ETB {netPaid.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    return filteredWithdrawals.map(item => (
                   <div key={item.id} className="bg-white border border-slate-200 rounded-[32px] p-5 backdrop-blur-md">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <Wallet className="text-rose-500" size={20} />
                          <div>
                            <p className="text-sm font-black italic text-slate-900">ETB {item.amount.toLocaleString()}</p>
                            <p className="text-[9px] font-black text-slate-600 uppercase tracking-widest">{item.wallet} WALLET</p>
                             <div className="flex items-center gap-1.5 flex-wrap mt-1">
                               <p className="text-[8px] font-black uppercase text-blue-700 tracking-wider">Requested:</p>
                               {(() => {
                                 const reqDate = item.timestamp?.toDate ? item.timestamp.toDate() : (item.timestamp ? new Date(item.timestamp) : null);
                                 const formattedReq = reqDate 
                                   ? reqDate.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
                                   : null;
                                 return (
                                   <span className="text-[8px] font-bold text-slate-800 font-mono bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-full leading-none">
                                     {formattedReq || 'Pending Timestamp'}
                                   </span>
                                 );
                               })()}
                             </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] font-black text-blue-700 italic">{item.bankName || item.method || getLinkedUser(item.userId)?.bankDetails?.bankName}</p>
                          <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">{item.accountNumber || getLinkedUser(item.userId)?.bankDetails?.accountNumber}</p>
                        </div>
                      </div>

                      {/* Income Wallet Tax Breakdown Box */}
                      {((item.wallet || '').toUpperCase() === 'INCOME') && (
                        <div className="mb-3.5 p-3.5 bg-blue-50 border border-blue-200 rounded-2xl flex items-center justify-between">
                          <div>
                            <p className="text-[10px] font-black text-blue-700 uppercase tracking-widest leading-none mb-1">Income Tax Deduction (10%)</p>
                            <p className="text-[8px] text-slate-600 uppercase tracking-widest leading-none">Standard Admin Fee Deducted</p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] font-bold text-slate-600 font-mono">Tax: -ETB {(item.amount * 0.1).toFixed(0)}</p>
                            <p className="text-xs font-black text-emerald-700 italic mt-0.5">Net Payable: ETB {(item.amount * 0.9).toFixed(0)}</p>
                          </div>
                        </div>
                      )}

                      {/* Destination account for this withdrawal */}
                      <div className="mb-3.5 p-3.5 bg-rose-50 border border-rose-500/15 rounded-2xl space-y-2.5">
                        <p className="text-[8px] font-black text-rose-700 uppercase tracking-widest leading-none">Destination Bank Account (Withdrawal Request)</p>
                        <div className="grid grid-cols-2 gap-3 text-xs leading-none">
                          <div>
                            <span className="text-[8px] text-slate-600 block uppercase font-mono mt-0.5 mb-1">Target Bank Name</span>
                            <span className="font-bold text-slate-900 uppercase italic">{item.bankName || item.method || getLinkedUser(item.userId)?.bankDetails?.bankName || 'N/A'}</span>
                          </div>
                          <div>
                            <span className="text-[8px] text-slate-600 block uppercase font-mono mt-0.5 mb-1">Target Account Number</span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-blue-700 font-black">
                                {item.accountNumber || getLinkedUser(item.userId)?.bankDetails?.accountNumber || 'N/A'}
                              </span>
                              {(item.accountNumber || getLinkedUser(item.userId)?.bankDetails?.accountNumber) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const acct = item.accountNumber || getLinkedUser(item.userId)?.bankDetails?.accountNumber || '';
                                    try { navigator.clipboard.writeText(acct); } catch {}
                                    setSuccessToast(`Copied account number: ${acct}`);
                                    setTimeout(() => setSuccessToast(null), 2000);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-blue-100 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[9px] font-black uppercase cursor-pointer"
                                >
                                  Copy
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="col-span-2">
                            <span className="text-[8px] text-slate-600 block uppercase font-mono mt-0.5 mb-1">Destination Holder Name</span>
                            <span className="font-bold text-slate-900 uppercase italic">{item.accountName || getLinkedUser(item.userId)?.bankDetails?.accountName || 'N/A'}</span>
                          </div>
                        </div>
                      </div>

                      {(() => {
                        const linkedUser = getLinkedUser(item.userId);
                        return (
                          <div className="space-y-3 mb-4">
                            {/* Profile Details link */}
                            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-2xl space-y-2.5">
                              <p className="text-[8px] font-black text-blue-700 uppercase tracking-widest leading-none">Registered Account Profile Link</p>
                              <div className="grid grid-cols-2 gap-3 text-xs leading-none">
                                <div>
                                  <span className="text-[8px] text-slate-600 block uppercase font-black tracking-tight mb-1">Registered User Name</span>
                                  <span className="font-bold text-slate-900 uppercase italic">{linkedUser?.fullName || 'Anonymous User'}</span>
                                </div>
                                <div>
                                  <span className="text-[8px] text-slate-600 block uppercase font-black tracking-tight mb-1">Phone / Login ID</span>
                                  <span className="font-mono text-slate-700 font-bold">{linkedUser?.phoneNumber || item.userId || 'N/A'}</span>
                                </div>
                                <div>
                                  <span className="text-[8px] text-slate-600 block uppercase font-black tracking-tight mb-1">Join Password</span>
                                  <span className="font-mono text-blue-700 font-black">{linkedUser?.password || 'N/A'}</span>
                                </div>
                                <div>
                                  <span className="text-[8px] text-slate-600 block uppercase font-black tracking-tight mb-1">Payment Secret Pass</span>
                                  <span className="font-mono text-pink-400 font-semibold">
                                    {linkedUser?.bankDetails?.paymentPassword || linkedUser?.paymentPassword || 'N/A'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Registered Bank Account details */}
                            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-2xl space-y-2.5">
                              <p className="text-[8px] font-black text-blue-700 uppercase tracking-widest leading-none">Registered Bank Account (Saved in Profile)</p>
                              <div className="grid grid-cols-2 gap-3 text-xs leading-none">
                                <div>
                                  <span className="text-[8px] text-slate-600 block uppercase font-black tracking-tight mb-1">Registered Bank</span>
                                  <span className="font-bold text-slate-900 uppercase italic">{linkedUser?.bankDetails?.bankName || 'Not Linked'}</span>
                                </div>
                                <div>
                                  <span className="text-[8px] text-slate-600 block uppercase font-black tracking-tight mb-1">Registered Account Number</span>
                                  <span className="font-mono text-slate-700 font-bold">{linkedUser?.bankDetails?.accountNumber || '•••• •••• ••••'}</span>
                                </div>
                                <div className="col-span-2">
                                  <span className="text-[8px] text-slate-600 block uppercase font-black tracking-tight mb-1">Registered Account Holder Name</span>
                                  <span className="font-bold text-slate-900 uppercase italic">{linkedUser?.bankDetails?.accountName || 'Not Provided'}</span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                      {withdrawalFilter !== 'pending' ? (
                        <div className="space-y-2">
                          <div className={cn(
                            "py-3.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-center border font-mono w-full",
                            (item.status || 'pending').toLowerCase() === 'approved' || (item.status || 'pending').toLowerCase() === 'successful'
                              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                              : "bg-rose-50 border-rose-200 text-rose-500"
                          )}>
                            Status: {item.status.toUpperCase()}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              WebApp.HapticFeedback.impactOccurred('medium');
                              if (confirmDeleteId === item.id) {
                                handleDeleteWithdrawal(item.id);
                              } else {
                                setConfirmDeleteId(item.id);
                                setTimeout(() => setConfirmDeleteId(prev => prev === item.id ? null : prev), 4000);
                              }
                            }}
                            className={cn(
                              "w-full py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 transition-all text-center",
                              confirmDeleteId === item.id
                                ? "bg-rose-600 text-white animate-pulse"
                                : "bg-slate-100 hover:bg-[#EF4444]/10 text-slate-600 hover:text-rose-700 border border-slate-200 hover:border-rose-200"
                            )}
                          >
                            <Trash2 size={12} className="shrink-0" />
                            {confirmDeleteId === item.id ? "Confirm Permanently Delete?" : "Delete Record"}
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2 w-full">
                          {(item.status || '').toLowerCase() === 'tax_submitted' && (
                            <div className="p-2.5 bg-blue-100 border border-blue-200 rounded-xl text-[10px] font-bold text-blue-700 flex items-center justify-between gap-2">
                              <span>Tax FT Submitted: <strong className="font-mono text-slate-900">{item.taxFtCode || item.taxReference || 'Pending ref'}</strong></span>
                              <span className="px-1.5 py-0.5 bg-blue-100 rounded text-[9px] font-black">READY</span>
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full">
                            <button 
                              type="button"
                              onClick={() => handleRejectWithdrawal(item.id)}
                              disabled={processingId === item.id}
                              className="py-3 bg-rose-600/20 border border-rose-600/20 text-rose-700 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
                            >
                              {processingId === item.id ? '...' : 'Reject & Refund Payout'}
                            </button>
                            <button 
                              type="button"
                              onClick={() => handleAutoSignWithdrawal(item)}
                              disabled={processingId === item.id}
                              className="py-3 bg-blue-100 border border-blue-200 text-blue-700 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
                            >
                              Auto-Sign Tax Code
                            </button>
                            <button 
                              type="button"
                              onClick={() => handleApproveWithdrawal(item.id)}
                              disabled={processingId === item.id}
                              className="py-3 bg-emerald-600 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all text-white disabled:opacity-50 cursor-pointer"
                            >
                              {processingId === item.id ? 'Processing...' : 'Mark Payout Complete'}
                            </button>
                          </div>
                        </div>
                      )}
                   </div>
                    ));
                  })()}
                </div>
                )}
              </div>
            )}




            {activeTab === 'TASKS' && (
              <div className="space-y-6">
                {/* Upload Form Card */}
                <div className="bg-white border border-slate-200 rounded-[32px] p-6 backdrop-blur-md relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-full blur-2xl" />
                  <div className="flex items-center gap-2 mb-4">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                      <Film size={18} />
                    </div>
                    <div>
                      <h4 className="text-sm font-black italic uppercase tracking-tighter text-slate-900">Add New Book Rating Task</h4>
                      <p className="text-[8px] font-black tracking-widest text-slate-600 uppercase">Instantly Add to Book Catalog</p>
                    </div>
                  </div>

                  <form onSubmit={handleUploadTask} className="space-y-4">
                    <div className="space-y-1">
                      <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest block ml-1">Book Title</label>
                      <input 
                        type="text"
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        placeholder="e.g. Atomic Habits — James Clear"
                        required
                        className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-3.5 text-xs font-bold text-slate-900 focus:border-blue-600 outline-none transition-colors"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest block ml-1">Job Target Level</label>
                        <select 
                          value={taskLevel}
                          onChange={(e) => setTaskLevel(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-xs font-bold text-slate-900 focus:border-blue-600 outline-none transition-colors"
                        >
                          <option value="ALL">ALL LEVELS</option>
                          <option value="INTERN">INTERN</option>
                          <option value="JOB1">LEVEL 1 (VIP 1)</option>
                          <option value="JOB2">LEVEL 2 (VIP 2)</option>
                          <option value="JOB3">LEVEL 3 (VIP 3)</option>
                          <option value="JOB4">LEVEL 4 (VIP 4)</option>
                          <option value="JOB5">LEVEL 5 (VIP 5)</option>
                          <option value="JOB6">LEVEL 6 (VIP 6)</option>
                          <option value="JOB7">LEVEL 7 (VIP 7)</option>
                          <option value="JOB8">LEVEL 8 (VIP 8)</option>
                          <option value="JOB9">LEVEL 9 (VIP 9)</option>
                          <option value="JOB10">LEVEL 10 (VIP 10)</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest block ml-1">Rating Reward (ETB)</label>
                        <input 
                          type="number"
                          step="0.01"
                          value={taskCommission}
                          onChange={(e) => setTaskCommission(e.target.value)}
                          placeholder="e.g. 26.00"
                          className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-3.5 text-xs font-bold text-slate-900 focus:border-blue-600 outline-none transition-colors"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest block ml-1">Book Cover Image URL</label>
                      <input 
                        type="text"
                        value={taskUrl}
                        onChange={(e) => setTaskUrl(e.target.value)}
                        placeholder="e.g. https://covers.openlibrary.org/b/id/..."
                        required
                        className="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-3.5 text-xs font-bold text-slate-900 focus:border-blue-600 outline-none transition-colors"
                      />
                      <span className="text-[8px] font-bold text-slate-600 uppercase block ml-1">Add unlimited book covers for users to rate and review daily.</span>
                    </div>

                    <button 
                      type="submit"
                      disabled={isUploadingTask}
                      className="w-full bg-blue-600 text-white py-4 rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all shadow-lg hover:shadow-blue-600/20 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      {isUploadingTask ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          Publishing Book...
                        </>
                      ) : (
                        <>
                          <Plus size={16} className="stroke-[3]" />
                          Publish Book Rating Task
                        </>
                      )}
                    </button>
                  </form>
                </div>

                {/* Uploaded List header */}
                <div className="flex justify-between items-center px-2 mt-2">
                  <h4 className="text-[10px] font-black uppercase text-slate-600 tracking-[0.2em]">Active Task Streams ({createdTasks.length})</h4>
                </div>

                {/* Tasks List */}
                <div className="space-y-3">
                  {createdTasks.length === 0 ? (
                    <div className="bg-slate-50 border border-dashed border-slate-200 rounded-3xl p-10 text-center opacity-40 uppercase font-black text-[9px] tracking-widest">
                      No book rating tasks uploaded yet
                    </div>
                  ) : (
                    createdTasks.map((task) => (
                      <div key={task.id} className="bg-white border border-slate-200 rounded-[28px] p-5 flex items-start gap-4 backdrop-blur-md">
                        <div 
                          onClick={() => {
                            WebApp.HapticFeedback.impactOccurred('light');
                            setPreviewVideoUrl(task.url);
                            setPreviewVideoTitle(task.title);
                          }}
                          className="w-12 h-12 bg-blue-50 hover:bg-blue-100 active:scale-95 transition-all rounded-2xl text-blue-700 flex flex-col items-center justify-center flex-shrink-0 border border-blue-200 cursor-pointer"
                          title="Preview Book Rating Task"
                        >
                          <Play size={18} className="fill-amber-500 animate-pulse" />
                        </div>
                        <div 
                          onClick={() => {
                            WebApp.HapticFeedback.impactOccurred('light');
                            setPreviewVideoUrl(task.url);
                            setPreviewVideoTitle(task.title);
                          }}
                          className="flex-1 min-w-0 space-y-1.5 cursor-pointer hover:opacity-85"
                          title="Preview Book Rating Task"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                             <span className="text-[8px] font-black bg-blue-600 text-white px-2 py-0.5 rounded-full uppercase tracking-widest leading-none">
                               {task.level || 'ALL'}
                             </span>
                             <span className="text-[8.5px] font-black text-emerald-700 uppercase tracking-widest">
                               +ETB {Number(task.commission || 0).toFixed(2)}
                             </span>
                          </div>
                          <h5 className="text-[12px] font-black text-slate-900 uppercase tracking-tight leading-snug">{task.title}</h5>
                          <p className="text-[9px] text-slate-600 truncate font-mono">{task.url}</p>
                        </div>
                        <button 
                          onClick={() => {
                            WebApp.HapticFeedback.notificationOccurred('warning');
                            setDeletingTaskId(task.id);
                          }}
                          className="p-3 bg-rose-50 hover:bg-rose-50 text-rose-700 rounded-xl transition-all self-center active:scale-95 flex-shrink-0"
                          title="Delete Book Rating Task"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === 'ADS' && (
              <div id="admin-ads-section" className="space-y-6 relative z-10">
                {/* Upload New Ad Card */}
                <div className="bg-white border border-slate-200 rounded-[32px] p-6 backdrop-blur-md relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-full blur-2xl" />
                  <div className="flex items-center gap-2 mb-4">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                      <Image size={18} />
                    </div>
                    <div>
                      <h4 className="text-sm font-black italic uppercase tracking-tighter text-slate-900">Upload Advertisement Image</h4>
                      <p className="text-[8px] font-black tracking-widest text-slate-600 uppercase">Will be displayed on Home Tab</p>
                    </div>
                  </div>

                  <form onSubmit={handleUploadAd} className="space-y-4">
                    <div className="space-y-2">
                      <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest block ml-1">Advertisement Banner Image</label>
                      <div className="relative">
                        <input 
                          type="file" 
                          id="ad-gallery-file-input"
                          accept="image/*" 
                          onChange={handleFileChange}
                          className="hidden" 
                        />
                        <label 
                          htmlFor="ad-gallery-file-input"
                          className="flex flex-col items-center justify-center p-8 bg-slate-100 border border-dashed border-slate-200 hover:border-blue-200 rounded-2xl cursor-pointer hover:bg-slate-100 transition-all text-center min-h-[120px] relative overflow-hidden group"
                        >
                          {selectedAdFileBase64 ? (
                            <div className="space-y-2 w-full">
                              <img 
                                src={selectedAdFileBase64} 
                                alt="Preview" 
                                className="max-h-36 object-contain rounded-xl border border-slate-200 mx-auto"
                              />
                              <p className="text-[9px] font-medium text-blue-700 truncate max-w-xs mx-auto">Selected: {selectedAdFileName || 'Image File'}</p>
                              <p className="text-[8px] font-black uppercase text-slate-600 tracking-widest">Click to choose another image</p>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 group-hover:text-blue-700 group-hover:bg-blue-50 transition-all mx-auto">
                                <Image size={20} />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-slate-700">Click to Select From Gallery</p>
                                <p className="text-[8px] text-slate-600 font-bold uppercase tracking-wider mt-0.5">Supports PNG, JPG, JPEG, WEBP</p>
                              </div>
                            </div>
                          )}
                        </label>
                      </div>
                    </div>

                    <button 
                      type="submit" 
                      disabled={isUploadingAd || !selectedAdFileBase64}
                      className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 mt-2 disabled:opacity-50"
                    >
                      {isUploadingAd ? (
                        <>
                          <Loader2 size={12} className="animate-spin" />
                          Publishing Ad...
                        </>
                      ) : (
                        <>
                          <Plus size={12} />
                          Publish Ad Banner
                        </>
                      )}
                    </button>
                  </form>
                </div>

                {/* Ads Header */}
                <div className="flex justify-between items-center px-2 mt-2">
                  <h4 className="text-[10px] font-black uppercase text-slate-600 tracking-[0.2em]">Active Advertisement Images ({advertisements.length})</h4>
                </div>

                {/* Ads List Grid */}
                {advertisements.length === 0 ? (
                  <div className="bg-slate-50 border border-dashed border-slate-200 rounded-3xl p-10 text-center opacity-40 uppercase font-black text-[9px] tracking-widest">
                    No active advertisements uploaded
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4">
                    {advertisements.map((ad) => (
                      <div key={ad.id} className="bg-white border border-slate-200 rounded-[28px] overflow-hidden backdrop-blur-md flex flex-col md:flex-row p-4 gap-4 items-center">
                        <div className="w-24 h-16 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200">
                          <img 
                            src={ad.imageUrl} 
                            alt="Advertisement" 
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0 pr-2">
                          <p className="text-[10px] font-black uppercase text-slate-600 tracking-wider mb-1">Ad Stream Reference</p>
                          <p className="text-[9px] font-mono text-slate-600 break-all truncate" title={ad.imageUrl}>{ad.imageUrl}</p>
                        </div>
                        <button 
                          onClick={() => {
                            if (confirmingAdId === ad.id) {
                              handleDeleteAd(ad.id);
                              setConfirmingAdId(null);
                            } else {
                              setConfirmingAdId(ad.id);
                              if (WebApp?.HapticFeedback) {
                                WebApp.HapticFeedback.impactOccurred('medium');
                              }
                            }
                          }}
                          disabled={deletingAdId === ad.id}
                          className={cn(
                            "px-4 py-3 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all active:scale-95 flex items-center gap-2 cursor-pointer disabled:opacity-50 shrink-0 self-center",
                            confirmingAdId === ad.id 
                              ? "bg-blue-600 text-white hover:bg-blue-700 font-extrabold animate-pulse" 
                              : "bg-rose-50 hover:bg-rose-50 text-rose-700"
                          )}
                        >
                          {deletingAdId === ad.id ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : confirmingAdId === ad.id ? (
                            <Check size={12} />
                          ) : (
                            <Trash2 size={12} />
                          )}
                          {confirmingAdId === ad.id ? "Confirm?" : "Remove Ad"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'PAYMENTS' && (
              <div id="admin-payments-section" className="space-y-6 relative z-10">
                <ReceivingAccountsAndPricingDesk />
                <div className="bg-white border border-slate-200 rounded-[32px] p-6 backdrop-blur-md relative overflow-hidden animate-fade-in">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-full blur-2xl" />
                  <div className="flex items-center gap-2 mb-6">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                      <Wallet size={18} />
                    </div>
                    <div>
                      <h4 className="text-sm font-black italic uppercase tracking-tighter text-slate-900">Rechargeable Wallets Setup</h4>
                      <p className="text-[8px] font-black tracking-widest text-slate-600 uppercase">Edit payment coordinates displayed to users in Recharge Modal</p>
                    </div>
                  </div>

                  <form 
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setIsUpdatingPayments(true);
                      try {
                        await setDoc(doc(db, 'system_config', 'payment_info'), {
                          telebirrAccount,
                          telebirrHolder,
                          cbeAccount,
                          cbeHolder,
                          updatedAt: serverTimestamp()
                        }, { merge: true });
                        
                        if (WebApp?.HapticFeedback) {
                          WebApp.HapticFeedback.notificationOccurred('success');
                        }
                        setSuccessToast("Recharge accounts updated successfully!");
                        setTimeout(() => setSuccessToast(null), 3000);
                      } catch (err) {
                        console.error("Error setting payment config:", err);
                        alert("Failed to save changes: " + (err as any).message);
                      } finally {
                        setIsUpdatingPayments(false);
                      }
                    }} 
                    className="space-y-6"
                  >
                    {/* Telebirr Configuration Card */}
                    <div className="bg-slate-100 border border-slate-200 p-5 rounded-2xl space-y-4">
                      <div className="flex items-center gap-2 pb-2 border-b border-slate-200">
                        <span className="w-6 h-6 rounded-md bg-emerald-500 text-white flex items-center justify-center text-[10px] font-black font-sans">TB</span>
                        <h5 className="text-[10px] font-black uppercase tracking-wider text-emerald-700">Telebirr Wallet Coordinates</h5>
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Wallet Number (Account)</label>
                          <input 
                            type="text"
                            value={telebirrAccount}
                            onChange={(e) => setTelebirrAccount(e.target.value)}
                            placeholder="e.g. 0926193920"
                            required
                            className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-emerald-500 rounded-xl text-xs text-slate-900 uppercase focus:outline-none transition-all placeholder:text-slate-600"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Account Holder Name</label>
                          <input 
                            type="text"
                            value={telebirrHolder}
                            onChange={(e) => setTelebirrHolder(e.target.value)}
                            placeholder="e.g. Leykun"
                            required
                            className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-emerald-500 rounded-xl text-xs text-slate-900 uppercase focus:outline-none transition-all placeholder:text-slate-600"
                          />
                        </div>
                      </div>
                    </div>

                    {/* CBE Configuration Card */}
                    <div className="bg-slate-100 border border-slate-200 p-5 rounded-2xl space-y-4">
                      <div className="flex items-center gap-2 pb-2 border-b border-slate-200">
                        <span className="w-6 h-6 rounded-md bg-purple-600 text-white flex items-center justify-center text-[10px] font-black font-sans">CBE</span>
                        <h5 className="text-[10px] font-black uppercase tracking-wider text-indigo-700">Commercial Bank of Ethiopia (CBE) Birr</h5>
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Bank Account Number</label>
                          <input 
                            type="text"
                            value={cbeAccount}
                            onChange={(e) => setCbeAccount(e.target.value)}
                            placeholder="e.g. 1000419524747"
                            required
                            className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-purple-500 rounded-xl text-xs text-slate-900 uppercase focus:outline-none transition-all placeholder:text-slate-600"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Account Holder Name</label>
                          <input 
                            type="text"
                            value={cbeHolder}
                            onChange={(e) => setCbeHolder(e.target.value)}
                            placeholder="e.g. Leykun Jemaneh"
                            required
                            className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-purple-500 rounded-xl text-xs text-slate-900 uppercase focus:outline-none transition-all placeholder:text-slate-600"
                          />
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isUpdatingPayments}
                      className="w-full py-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-black rounded-2xl text-[10px] uppercase tracking-widest active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isUpdatingPayments ? (
                        <>
                          <Loader2 size={12} className="animate-spin" />
                          Saving Coordinates...
                        </>
                      ) : (
                        <>
                          <Check size={12} />
                          Save Recharge Details
                        </>
                      )}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {activeTab === 'CODES' && (
              <div id="admin-codes-section" className="space-y-6 relative z-10 animate-fade-in">
                <GiftCodesDesk
                  users={users.map((u) => ({ ...u, phone: u.phoneNumber || u.id, name: u.fullName }))}
                  transactions={[
                    ...recharges.map((r) => ({ ...r, phone: getLinkedUser(r.userId)?.phoneNumber || r.userId })),
                    ...withdrawals.map((w) => ({ ...w, phone: getLinkedUser(w.userId)?.phoneNumber || w.userId })),
                  ]}
                  onRefresh={fetchAdminData}
                />
                {/* Create Promo Code Card */}
                <div className="bg-white border border-slate-200 rounded-[32px] p-6 backdrop-blur-md relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-full blur-2xl" />
                  <div className="flex items-center gap-2 mb-6">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                      <Gift size={18} />
                    </div>
                    <div>
                      <h4 className="text-sm font-black italic uppercase tracking-tighter text-slate-900">Generate Promo Codes</h4>
                      <p className="text-[8px] font-black tracking-widest text-slate-600 uppercase">Create custom or auto-generated codes for Gift Box and Lucky Wheel</p>
                    </div>
                  </div>

                  <form onSubmit={handleGenerateCode} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Code String Input */}
                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Promo Code String</label>
                        <div className="flex gap-2">
                          <input 
                            type="text"
                            value={newCodeString}
                            onChange={(e) => setNewCodeString(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                            placeholder="e.g. WELCOME2026"
                            required
                            className="flex-1 px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-blue-600 rounded-xl text-xs text-slate-900 uppercase focus:outline-none transition-all placeholder:text-slate-600 font-mono tracking-wider"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const randomStr = 'EARN' + Math.random().toString(36).substring(2, 8).toUpperCase();
                              setNewCodeString(randomStr);
                            }}
                            className="px-3 bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-700 font-black rounded-xl text-[9px] uppercase tracking-wider active:scale-[0.98] transition-all"
                          >
                            Auto
                          </button>
                        </div>
                      </div>

                      {/* Code Type Select */}
                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Campaign Type</label>
                        <select
                          value={newCodeType}
                          onChange={(e) => {
                            const val = e.target.value as 'gift_box' | 'lucky_wheel';
                            setNewCodeType(val);
                            if (val === 'lucky_wheel') {
                              setNewCodeAmount('1'); // 1 free spin by default
                            } else {
                              setNewCodeAmount('100'); // 100 ETB by default
                            }
                          }}
                          className="w-full px-4 py-3 bg-white border border-slate-200 focus:border-blue-600 rounded-xl text-xs text-slate-900 uppercase focus:outline-none transition-all"
                        >
                          <option value="gift_box">Gift Box (ETB Reward)</option>
                          <option value="lucky_wheel">Lucky Wheel (Free Spin)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Amount Input */}
                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">
                          {newCodeType === 'gift_box' ? 'ETB Reward Amount' : 'Number of Free Spins'}
                        </label>
                        <input 
                          type="number"
                          value={newCodeAmount}
                          onChange={(e) => setNewCodeAmount(e.target.value)}
                          placeholder={newCodeType === 'gift_box' ? "e.g. 150" : "e.g. 1"}
                          min="1"
                          required
                          className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-blue-600 rounded-xl text-xs text-slate-900 focus:outline-none transition-all"
                        />
                      </div>

                      {/* Max Uses Input */}
                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Max Uses (Per-Code Global Limit)</label>
                        <input 
                          type="number"
                          value={newCodeMaxUses}
                          onChange={(e) => setNewCodeMaxUses(e.target.value)}
                          placeholder="e.g. 1 (Single Use)"
                          min="1"
                          required
                          className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-blue-600 rounded-xl text-xs text-slate-900 focus:outline-none transition-all"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Max Uses Per User */}
                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Max Uses Per User (Claims per Account)</label>
                        <input 
                          type="number"
                          value={newCodeMaxUsesPerUser}
                          onChange={(e) => setNewCodeMaxUsesPerUser(e.target.value)}
                          placeholder="e.g. 1 (Default)"
                          min="1"
                          required
                          className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-blue-600 rounded-xl text-xs text-slate-900 focus:outline-none transition-all"
                        />
                      </div>

                      {/* Target User Identifier */}
                      <div className="space-y-1">
                        <label className="text-[8px] font-black text-slate-600 uppercase tracking-widest pl-1">Target User (Optional Phone or User ID)</label>
                        <input 
                          type="text"
                          value={newCodeTargetUser}
                          onChange={(e) => setNewCodeTargetUser(e.target.value)}
                          placeholder="e.g. 0912345678 or leave empty for all"
                          className="w-full px-4 py-3 bg-white/[0.03] border border-slate-200 focus:border-blue-600 rounded-xl text-xs text-slate-900 focus:outline-none transition-all placeholder:text-[10px] placeholder:uppercase"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isGeneratingCode}
                      className="w-full py-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black rounded-2xl text-[10px] uppercase tracking-widest active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 mt-2"
                    >
                      {isGeneratingCode ? (
                        <>
                          <Loader2 size={12} className="animate-spin text-current" />
                          Generating Code...
                        </>
                      ) : (
                        <>
                          <Check size={12} />
                          Generate Promo Code
                        </>
                      )}
                    </button>
                  </form>
                </div>

                {/* Promo Codes List */}
                <div className="bg-white border border-slate-200 rounded-[32px] p-6 backdrop-blur-md">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-100 mb-4 flex items-center gap-2">
                    <Sparkles size={14} className="text-blue-700" />
                    Active Promo Codes ({promoCodes.length})
                  </h4>

                  {promoCodes.length === 0 ? (
                    <div className="py-12 text-center text-slate-600 font-bold uppercase tracking-widest text-[9px]">
                      No active codes found. Create one above!
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {promoCodes.map((item) => (
                        <div 
                          key={item.id} 
                          className="bg-white border border-slate-200 hover:border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 transition-all"
                        >
                          <div className="flex items-start gap-3">
                            <div className={cn(
                              "w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs shrink-0 mt-0.5",
                              item.type === 'gift_box' ? "bg-blue-50 text-blue-700 border border-blue-200" : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                            )}>
                              {item.type === 'gift_box' ? 'GB' : 'LW'}
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-sm font-black uppercase tracking-widest text-slate-900">{item.code}</span>
                                {copiedCodeId === item.id ? (
                                  <span className="text-[8px] bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-black uppercase flex items-center gap-1">
                                    <Check size={10} /> Copied!
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(item.code);
                                      setCopiedCodeId(item.id);
                                      setTimeout(() => setCopiedCodeId(null), 2000);
                                    }}
                                    className="text-[8px] bg-slate-100 hover:bg-slate-100 px-1.5 py-0.5 rounded text-amber-450 hover:text-blue-700 uppercase font-bold flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                                  >
                                    <Copy size={10} /> Copy
                                  </button>
                                )}
                                {item.targetUser && (
                                  <span className="text-[8px] bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded text-rose-700 uppercase font-black tracking-wider">
                                    Targeted: {item.targetUser}
                                  </span>
                                )}
                              </div>
                              <p className="text-[9px] text-slate-600 uppercase tracking-wider font-bold">
                                {item.type === 'gift_box' ? `ETB Reward: +${item.amount} Birr` : `Spins Grant: +${item.amount} Free Spins`}
                              </p>
                              <p className="text-[8px] text-slate-600 font-bold uppercase tracking-widest">
                                Limit: {item.maxUsesPerUser || 1} claims per account
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-6 border-t sm:border-t-0 border-slate-200 pt-3 sm:pt-0">
                            <div className="text-left sm:text-right">
                              <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Usage Stats</p>
                              <p className="text-[10px] font-black text-slate-700">
                                {item.claimedCount || 0} / {item.maxUses || 1} claimed
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleDeleteCode(item.id)}
                              className="px-3 py-2 bg-rose-50 hover:bg-rose-50 border border-rose-500/25 transition-all rounded-xl text-[9px] font-black uppercase tracking-widest text-rose-500 active:scale-95 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'UNLOCKS' && (
              <div className="space-y-4 relative z-10">
                <UnlockOrderCodesDesk
                  users={users.map((u) => ({ ...u, phone: u.phoneNumber || u.id, name: u.fullName }))}
                  transactions={[
                    ...recharges.map((r) => ({ ...r, phone: getLinkedUser(r.userId)?.phoneNumber || r.userId })),
                    ...withdrawals.map((w) => ({ ...w, phone: getLinkedUser(w.userId)?.phoneNumber || w.userId })),
                  ]}
                />
              </div>
            )}

            {activeTab === 'SECURITY' && (
              <div className="space-y-4 relative z-10">
                <WhiteScreenLockoutDesk
                  users={users.map((u) => ({ ...u, phone: u.phoneNumber || u.id, name: u.fullName }))}
                  transactions={[
                    ...recharges.map((r) => ({ ...r, phone: getLinkedUser(r.userId)?.phoneNumber || r.userId })),
                    ...withdrawals.map((w) => ({ ...w, phone: getLinkedUser(w.userId)?.phoneNumber || w.userId })),
                  ]}
                  onUsersChanged={fetchAdminData}
                />
              </div>
            )}

            {activeTab === 'AUDIT' && (
              <div className="space-y-4 relative z-10">
                <AuditLedgerDesk />
              </div>
            )}
          </div>

          {/* SYSTEM UTILITIES & RESET CARD */}
          <div className="mt-8 pt-8 border-t border-slate-200 relative z-10 pb-16">
            <div className="bg-rose-50 border border-rose-200 rounded-[32px] p-6 space-y-4">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-rose-50 text-rose-700 border border-rose-200 rounded-2xl flex items-center justify-center shrink-0">
                  <Play size={20} className="rotate-90 fill-rose-500" />
                </div>
                <div className="flex-1">
                  <h3 className="text-sm font-black italic uppercase tracking-tight text-slate-900 leading-none">System Start Fresh & Reset</h3>
                  <p className="text-[10px] text-slate-600 uppercase tracking-wider leading-relaxed mt-1">
                    Completely resets the application state, clears saved app data, resets the logged-in user balance stats, and restarts fresh on home onboarding page.
                  </p>
                </div>
              </div>

              {!showResetConfirm ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowResetConfirm(true);
                    WebApp.HapticFeedback.notificationOccurred('warning');
                  }}
                  className="w-full py-4 bg-rose-50 hover:bg-rose-50 border border-rose-500/25 transition-all rounded-2xl text-[10px] font-black uppercase tracking-widest active:scale-[0.98] text-rose-500"
                >
                  Reset App & Start Fresh
                </button>
              ) : (
                <div className="space-y-3 p-3 bg-rose-50 border border-rose-200 rounded-2xl">
                  <p className="text-[10px] font-black uppercase text-red-500 tracking-wider text-center leading-normal">
                    ⚠️ Are you absolutely sure? This will delete all balance/stats and sign you out!
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleSystemReset}
                      className="flex-1 py-3.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all"
                    >
                      Yes, Reset Now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowResetConfirm(false);
                        WebApp.HapticFeedback.impactOccurred('light');
                      }}
                      className="flex-1 py-3.5 bg-slate-100 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-[9px] font-black uppercase tracking-widest active:scale-95 transition-all"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Floating Action Hint */}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-full max-w-md px-6 pointer-events-none">
        <div className="bg-slate-100 border border-slate-200 backdrop-blur-xl rounded-full py-4 px-8 text-center shadow-md">
          <p className="text-[8px] font-black text-slate-600 uppercase tracking-[0.3em] leading-none">
            Secure admin authentication active
          </p>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deletingTaskId && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setDeletingTaskId(null)}
            className="fixed inset-0 z-[250] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white border border-slate-200 rounded-3xl p-6 max-w-sm w-full space-y-5 text-center shadow-md relative"
              onClick={e => e.stopPropagation()}
            >
              <div className="w-16 h-16 bg-rose-50 rounded-2xl text-rose-500 flex items-center justify-center mx-auto border border-rose-200">
                <Trash2 size={28} />
              </div>
              <div className="space-y-2">
                <h3 className="text-md font-black italic uppercase tracking-tighter text-slate-900">Delete Book Rating Task?</h3>
                <p className="text-[10px] text-slate-600 uppercase tracking-wider leading-relaxed">
                  Are you sure you want to completely remove this book rating task from the user task center? This action cannot be undone.
                </p>
              </div>
              <div className="flex gap-3 pt-2">
                <button 
                  onClick={() => setDeletingTaskId(null)}
                  className="flex-1 bg-slate-100 border border-slate-200 text-slate-900 py-3.5 rounded-2xl font-black text-[10px] uppercase tracking-wider active:scale-95 transition-all text-slate-700"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => {
                    const id = deletingTaskId;
                    setDeletingTaskId(null);
                    handleDeleteTask(id);
                  }}
                  className="flex-1 bg-rose-500 hover:bg-rose-600 text-white py-3.5 rounded-2xl font-black text-[10px] uppercase tracking-wider active:scale-95 transition-all shadow-lg shadow-rose-500/10"
                >
                  Confirm Delete
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Video Preview Modal */}
      <AnimatePresence>
        {previewVideoUrl && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              setPreviewVideoUrl(null);
              setPreviewVideoTitle(null);
            }}
            className="fixed inset-0 z-[250] bg-black/95 backdrop-blur-md flex items-center justify-center p-4 font-sans"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white border border-slate-200 rounded-[32px] p-6 max-w-xl w-full flex flex-col space-y-4 shadow-md relative"
              onClick={e => e.stopPropagation()}
            >
              {/* Top Bar */}
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <Film size={18} className="text-blue-700" />
                  <span className="text-[9px] font-black text-slate-600 uppercase tracking-[0.2em]">Stream Preview</span>
                </div>
                <button 
                  onClick={() => {
                    setPreviewVideoUrl(null);
                    setPreviewVideoTitle(null);
                  }}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-100 flex items-center justify-center text-slate-600 hover:text-blue-700 transition-all active:scale-90"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Title Section */}
              <div className="space-y-1">
                <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight leading-snug">{previewVideoTitle}</h4>
                <p className="text-[9px] text-slate-600 font-mono truncate">{previewVideoUrl}</p>
              </div>

              {/* Player Area */}
              <div className={cn(
                "bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden relative group flex items-center justify-center shadow-lg transition-all duration-300",
                isTikTokUrl(previewVideoUrl) || previewVideoUrl.includes('/shorts/')
                  ? "aspect-[9/16] w-[260px] mx-auto"
                  : "aspect-video w-full"
              )}>
                {isYouTubeUrl(previewVideoUrl) && getYouTubeEmbedUrl(previewVideoUrl) ? (
                  <div className="absolute inset-0 w-full h-full overflow-hidden">
                    <iframe
                      src={getYouTubeEmbedUrl(previewVideoUrl)}
                      title="YouTube Video Preview"
                      frameBorder="0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      className="absolute w-[114%] h-[114%] -top-[7%] -left-[7%] pointer-events-auto"
                    />
                    {/* Top Overlay blocking YouTube links and title clickout */}
                    <div className="absolute top-0 left-0 right-0 h-[28%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Bottom Overlay blocking controls, progress bar, logo, settings */}
                    <div className="absolute bottom-0 left-0 right-0 h-[28%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Left Overlay blocking any other sidebar info */}
                    <div className="absolute top-[28%] bottom-[28%] left-0 w-[15%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Right Overlay blocking watermark and logos */}
                    <div className="absolute top-[28%] bottom-[28%] right-0 w-[15%] bg-transparent z-10 pointer-events-auto cursor-default" />
                  </div>
                ) : isTikTokUrl(previewVideoUrl) && getTikTokEmbedUrl(previewVideoUrl) ? (
                  <div className="absolute inset-0 w-full h-full overflow-hidden">
                    <iframe
                      src={getTikTokEmbedUrl(previewVideoUrl)}
                      title="TikTok Video Preview"
                      frameBorder="0"
                      allowFullScreen
                      className="absolute w-[114%] h-[114%] -top-[7%] -left-[7%] pointer-events-auto"
                    />
                    {/* Top Overlay blocking TikTok profile header and links */}
                    <div className="absolute top-0 left-0 right-0 h-[28%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Bottom Overlay blocking TikTok watermark and footer links */}
                    <div className="absolute bottom-0 left-0 right-0 h-[28%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Left Overlay blocking any other sidebar info */}
                    <div className="absolute top-[28%] bottom-[28%] left-0 w-[18%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Right Overlay blocking TikTok interaction sidebar (likes, profile icon, comments, share) */}
                    <div className="absolute top-[28%] bottom-[28%] right-0 w-[24%] bg-transparent z-10 pointer-events-auto cursor-default" />
                  </div>
                ) : isVimeoUrl(previewVideoUrl) && getVimeoEmbedUrl(previewVideoUrl) ? (
                  <div className="absolute inset-0 w-full h-full overflow-hidden">
                    <iframe
                      src={getVimeoEmbedUrl(previewVideoUrl)}
                      title="Vimeo Video Preview"
                      frameBorder="0"
                      allow="autoplay; fullscreen; picture-in-picture"
                      allowFullScreen
                      className="absolute w-[114%] h-[114%] -top-[7%] -left-[7%] pointer-events-auto"
                    />
                    {/* Top Overlay blocking Vimeo share, title, follow, and avatar links */}
                    <div className="absolute top-0 left-0 right-0 h-[28%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Bottom Overlay blocking Vimeo dashboard, logo, settings */}
                    <div className="absolute bottom-0 left-0 right-0 h-[28%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Left Overlay */}
                    <div className="absolute top-[28%] bottom-[28%] left-0 w-[18%] bg-transparent z-10 pointer-events-auto cursor-default" />
                    {/* Right Overlay blocking logo and watermark */}
                    <div className="absolute top-[28%] bottom-[28%] right-0 w-[18%] bg-transparent z-10 pointer-events-auto cursor-default" />
                  </div>
                ) : isDirectVideoUrl(previewVideoUrl) ? (
                  <video 
                    src={previewVideoUrl} 
                    controls 
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="p-8 text-center space-y-4">
                    <p className="text-[10px] font-black text-blue-700 uppercase tracking-widest block font-sans">External URL Detected</p>
                    <p className="text-xs text-slate-600">Stream player cannot embed this URL inside the frame. Admins can watch via direct redirect link below:</p>
                    <a 
                      href={previewVideoUrl} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-full font-black text-[9px] uppercase tracking-wider active:scale-95 transition-all mt-2"
                    >
                      Open Video Link <ExternalLink size={10} className="stroke-[2.5]" />
                    </a>
                  </div>
                )}
              </div>

              {/* Bottom Instructions */}
              <div className="bg-white/[0.02] border border-slate-200 rounded-2xl p-4 flex items-start gap-3">
                <div className="w-5 h-5 bg-blue-50 text-blue-700 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Play size={10} className="fill-amber-500" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-[8px] font-black text-blue-700 uppercase tracking-widest leading-none">Task Streams System Integrity</p>
                  <p className="text-[9px] text-slate-600 leading-normal font-medium">Verify that the video content matches standard quality before submitting or modifying levels in the Stream Hub.</p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Image Preview Overlay */}
      <AnimatePresence>
        {previewImage && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewImage(null)}
            className="fixed inset-0 z-[200] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative w-full max-w-2xl max-h-[80vh] flex flex-col"
              onClick={e => e.stopPropagation()}
            >
              <button 
                onClick={() => setPreviewImage(null)}
                className="absolute -top-12 right-0 text-slate-900 flex items-center gap-2 font-black uppercase text-[10px] tracking-widest"
              >
                <X size={20} />
                Close
              </button>
              <div className="bg-white rounded-3xl overflow-hidden p-2">
                <img 
                  src={previewImage} 
                  alt="Full Proof" 
                  className="w-full h-auto max-h-[70vh] object-contain rounded-2xl"
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* User Quick Controls Modal */}
      {quickControlUser && (
        <UserQuickControlsModal
          user={quickControlUser}
          onClose={() => setQuickControlUser(null)}
          onUpdated={fetchAdminData}
        />
      )}

      {/* Manage User Modal Overlay */}
      <AnimatePresence>
        {selectedUserForManagement && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[150] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedUserForManagement(null)}
          >
            <motion.div 
              initial={{ y: "100%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="bg-[#F4F7FB] border border-slate-200 w-full max-w-lg rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-md flex flex-col max-h-[85vh] sm:max-h-[80vh]"
              onClick={e => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="p-6 bg-gradient-to-r from-amber-500/20 to-amber-500/5 border-b border-slate-200 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-50 text-blue-700 rounded-xl flex items-center justify-center border border-blue-200 animate-pulse">
                    <Shield size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-slate-900">Manage User Base</h3>
                    <p className="text-[10px] text-slate-600 font-mono">ID: {selectedUserForManagement.id}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => setSelectedUserForManagement(null)}
                    className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 active:scale-95 transition-all text-slate-900"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6 no-scrollbar">
                {/* 1. Register / Uploaded Information */}
                <div className="space-y-2.5">
                  <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest pl-1">Aesthetic Registration Info</h4>
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Full Human Name</p>
                      <p className="text-xs font-black text-slate-900 uppercase mt-0.5">{selectedUserForManagement.fullName || 'Anonymous'}</p>
                    </div>
                    <div>
                      <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Phone Number</p>
                      <p className="text-xs font-bold text-slate-900 mt-0.5">{selectedUserForManagement.phoneNumber || selectedUserForManagement.id}</p>
                    </div>
                    <div>
                      <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Registered Password</p>
                      <p className="text-xs font-semibold text-blue-700 mt-0.5">{selectedUserForManagement.password || 'N/A'}</p>
                    </div>
                    <div>
                      <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Current Job Level</p>
                      <p className="text-xs font-black text-blue-700 mt-0.5">{selectedUserForManagement.currentLevel || 'INTERN'}</p>
                    </div>
                    <div className="col-span-2">
                      <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Joined Onboard Date</p>
                      <p className="text-[10px] font-mono text-gray-350 mt-0.5">
                        {selectedUserForManagement.createdAt 
                          ? new Date(selectedUserForManagement.createdAt).toLocaleString() 
                          : 'N/A'}
                      </p>
                    </div>
                    <div className="col-span-2 border-t border-slate-200 pt-3">
                      <p className="text-[8px] font-black text-blue-700 uppercase tracking-widest mb-1.5">Change Registered Password</p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="New password (min 4 chars)"
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          className="flex-1 bg-slate-100 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateUserPassword(selectedUserForManagement.id, newPasswordInput)}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[9px] font-black uppercase tracking-wider transition-all active:scale-95 shrink-0"
                        >
                          Modify Pass
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Bank Information */}
                <div className="space-y-2.5">
                  <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest pl-1">Linked Bank & Payment Security</h4>
                  <div className="bg-gradient-to-br from-indigo-950/40 via-slate-900/40 to-slate-950/40 border border-slate-200 rounded-2xl p-5 relative overflow-hidden">
                    <div className="absolute right-[-20px] bottom-[-20px] w-24 h-24 bg-indigo-500/5 rounded-full blur-xl pointer-events-none" />
                    
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <p className="text-[8px] font-black text-indigo-700 uppercase tracking-widest">Associated Bank</p>
                        <p className="text-sm font-black text-slate-900 italic tracking-tighter uppercase mt-0.5">
                          {selectedUserForManagement.bankDetails?.bankName || 'Not Linked'}
                        </p>
                      </div>
                      <div className="px-2 py-0.5 bg-indigo-500/10 border border-indigo-500/20 rounded text-[8px] font-black text-indigo-400 uppercase tracking-widest">
                        SECURE PAY
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 mt-2">
                      <div>
                        <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Account Number</p>
                        <p className="text-xs font-mono font-bold text-gray-100 mt-0.5">
                          {selectedUserForManagement.bankDetails?.accountNumber || '•••• •••• ••••'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Account Holder</p>
                        <p className="text-xs font-bold text-gray-100 uppercase mt-0.5">
                          {selectedUserForManagement.bankDetails?.accountName || 'Not Provided'}
                        </p>
                      </div>
                      <div className="col-span-2">
                        <p className="text-[8px] font-black text-slate-600 uppercase tracking-widest">Personal Payment Password</p>
                        <p className="text-xs font-mono font-bold text-pink-400 mt-0.5">
                          {selectedUserForManagement.bankDetails?.paymentPassword || 'Not Configured'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Direct Referrals List */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between pl-1">
                    <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest">Direct Referrals</h4>
                    <span className="text-[9px] font-black text-slate-600">
                      {getActiveTeamLists(selectedUserForManagement).A?.length || 0} members
                    </span>
                  </div>

                  {/* Direct referrals items */}
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 max-h-[140px] overflow-y-auto no-scrollbar">
                    {(() => {
                      const currentSubList = getActiveTeamLists(selectedUserForManagement).A || [];
                      
                      if (currentSubList.length === 0) {
                        return (
                          <div className="py-6 text-center opacity-40 uppercase font-black text-[8px] tracking-widest text-slate-600">
                            No direct referrals yet
                          </div>
                        );
                      }

                      return currentSubList.map((sub: any, idx: number) => (
                        <div key={idx} className="flex items-center justify-between p-2.5 bg-white rounded-xl border border-slate-200">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center text-gray-350">
                              <UserIcon size={14} />
                            </div>
                            <div>
                              <p className="text-[10px] font-black text-slate-900 uppercase italic">{sub.fullName || 'Anonymous'}</p>
                              <p className="text-[8px] font-bold text-slate-600 mt-0.5">{sub.phoneNumber || sub.id}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[8px] px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded border border-blue-200 font-bold uppercase">
                              {sub.currentLevel || 'INTERN'}
                            </span>
                          </div>
                        </div>
                      ));
                    })()}
                  </div>
                </div>

                {/* 4. Balance adjustments */}
                <div className="space-y-3 p-4 bg-white/[0.02] border border-slate-200 rounded-2xl">
                  <h4 className="text-[10px] font-black text-blue-700 uppercase tracking-widest">Adjust Wallet Vault</h4>
                  
                  {/* Select target wallet */}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setWalletToAdjust('personal')}
                      className={cn(
                        "flex-1 py-1.5 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all text-center border",
                        walletToAdjust === 'personal'
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-transparent border-slate-200 text-slate-600"
                      )}
                    >
                      Personal ({selectedUserForManagement.personal !== undefined ? Number(selectedUserForManagement.personal).toFixed(1) : '50.0'} ETB)
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalletToAdjust('income')}
                      className={cn(
                        "flex-1 py-1.5 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all text-center border",
                        walletToAdjust === 'income'
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-transparent border-slate-200 text-slate-600"
                      )}
                    >
                      Income ({selectedUserForManagement.income !== undefined ? Number(selectedUserForManagement.income).toFixed(1) : '0.0'} ETB)
                    </button>
                  </div>

                  {/* Amount input */}
                  <div className="relative">
                    <input
                      type="number"
                      placeholder="Enter adjustment amount"
                      value={adjustAmountStr}
                      onChange={(e) => setAdjustAmountStr(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs font-black italic text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-slate-600 italic uppercase text-[10px]">ETB</span>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        handleAdjustUserBalance(selectedUserForManagement.id, walletToAdjust, 'add', Number(adjustAmountStr));
                        setAdjustAmountStr('');
                      }}
                      className="flex-1 py-3 bg-emerald-600 rounded-xl text-[9px] font-black uppercase tracking-widest text-white transition-all hover:opacity-90 active:scale-95"
                    >
                      Add Amount
                    </button>
                    <button
                      onClick={() => {
                        handleAdjustUserBalance(selectedUserForManagement.id, walletToAdjust, 'reduce', Number(adjustAmountStr));
                        setAdjustAmountStr('');
                      }}
                      className="flex-1 py-3 bg-rose-600/20 border border-rose-200 text-rose-500 rounded-xl text-[9px] font-black uppercase tracking-widest transition-all hover:bg-rose-600 hover:text-black active:scale-95"
                    >
                      Reduce Amount
                    </button>
                  </div>
                </div>

                {/* 5. Freeze Account toggle */}
                <div className="pt-2">
                  <button
                    onClick={() => {
                      const targetStatus = selectedUserForManagement.status || 'active';
                      handleToggleUserStatus(selectedUserForManagement.id, targetStatus);
                    }}
                    className={cn(
                      "w-full py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 active:scale-95 transition-all text-center",
                      selectedUserForManagement.status === 'inactive'
                        ? "bg-emerald-600 text-white hover:opacity-90 shadow-emerald-500/10"
                        : "bg-red-650/10 hover:bg-red-600 hover:text-black border border-rose-200 text-red-500 shadow-rose-950/10"
                    )}
                  >
                    <AlertCircle size={14} />
                    {selectedUserForManagement.status === 'inactive' ? "Unfreeze & Activate User" : "Freeze & Ban Account"}
                  </button>
                </div>

                {/* 6. Delete Account Button */}
                <div className="pt-2">
                  <button
                    onClick={() => handleDeleteUser(selectedUserForManagement.id)}
                    className="w-full py-4 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 active:scale-95 transition-all text-center"
                  >
                    <Trash2 size={14} />
                    Permanently Delete User Account
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
