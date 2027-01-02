import * as React from 'react';
import { useState, useEffect, useRef } from 'react';
import WebApp from '@twa-dev/sdk';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Home as HomeIcon, 
  Wallet, 
  TrendingUp, 
  CheckSquare, 
  User, 
  ArrowUpCircle, 
  ArrowDownCircle, 
  Users, 
  Mail, 
  MessageCircle, 
  Globe, 
  Bell,
  Settings,
  HelpCircle,
  Download,
  LogOut,
  FileText,
  ScrollText,
  BookOpen,
  PieChart,
  Calendar,
  ChevronRight,
  Share2,
  Plus,
  Check,
  X,
  Phone,
  Lock,
  Clock,
  History,
  Shield,
  ShieldAlert,
  Star,
  Film,
  Play,
  Loader2,
  RefreshCw,
  Info,
  ExternalLink,
  Gift,
  Disc,
  Send
} from 'lucide-react';
import { JOBS, INVESTMENTS, JobLevel, UP_LEVEL_RULES, TASK_RULES, POSITION_RULES, LEVEL_UPGRADE_BONUS_PERCENT, getLevelUpgradeBonus } from './constants';
import { cn } from './lib/utils';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { WithdrawModal, WithdrawResult } from './components/WithdrawModal';
import { RechargeModal } from './components/RechargeModal';
import { SupportCenter } from './components/SupportCenter';
import { InviteModal } from './components/InviteModal';
import { TeamModal } from './components/TeamModal';
import { AccountSettingsModal } from './components/AccountSettingsModal';
import { WithdrawalHistoryModal } from './components/WithdrawalHistoryModal';
import { TaskHistoryModal } from './components/TaskHistoryModal';
import { FinancialRecordModal } from './components/FinancialRecordModal';
import { PersonalInfoModal } from './components/PersonalInfoModal';
import { AboutUsModal } from './components/AboutUsModal';
import { SigningModal } from './components/SigningModal';
import { OnboardingTutorial } from './components/OnboardingTutorial';
import { LoginPage } from './components/LoginPage';
import { GiftBoxModal } from './components/GiftBoxModal';
import { LuckyWheelModal } from './components/LuckyWheelModal';
import { ShareBalanceModal } from './components/ShareBalanceModal';
import { CommunityModal } from './components/CommunityModal';
import { WhiteScreenLockoutOverlay, UnlockCodeRedeemModal } from './components/WhiteScreenLockoutOverlay';
import { InviteGiftSection, InviteGiftCreditResult } from './components/InviteGiftSection';
import { ApkDownloadButton } from './components/ApkDownloadButton';
import { promptWebApkInstall, useWebApkInstall } from './utils/webApkInstall';
import {
  INVITE_BONUS_AMOUNT,
  JOB_INVITE_GIFT_PERCENT,
  REGISTER_BONUS_AMOUNT,
  generateGiftBonusCode,
  isRegularUserLevel,
  verifyGiftBonusCode,
} from './utils/inviteGiftCodeEngine';
import {
  getGlobalUsedInviteKeys,
  getInviteStateForPhone,
  recordClaimedInviteGiftReward,
  releasePendingInviteEarningsForPhone,
  saveJobUpgradeGiftCode,
} from './utils/inviteStorage';
import { BookCoverArt, BookCatalogItem, buildGeneratedBook, fetchRealBooksPage, normalizeDbTaskToBook } from './components/BookCoverCard';
import aboutBooksBg from './assets/images/about_books_bg_1798706276642.jpg';
import { toPng } from 'html-to-image';
import { TRANSLATIONS, Language } from './translations';
import { auth, db, handleFirestoreError, OperationType, getUserDocId, isUserAdmin, logoutUser } from './lib/firebase';
import { apiUrl } from './lib/apiConfig';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot, getDoc, setDoc, collection, query, where } from 'firebase/firestore';
import bannerDigitalImg from './assets/images/earnlink_banner_digital_1798397777301.jpg';
import bannerAnalyticsImg from './assets/images/earnlink_banner_analytics_1798397778554.jpg';
import bannerGrowthImg from './assets/images/earnlink_banner_growth_1798397778438.jpg';
import bannerNetworkImg from './assets/images/earnlink_banner_network_1798397779083.jpg';

type Page = 'HOME' | 'FUND' | 'INCOME' | 'TASK' | 'PROFILE';

const jobLevelToNum = (lvl: string): number => {
  if (lvl === JobLevel.INTERN || !lvl) return 0;
  const match = lvl.match(/\d+/);
  return match ? parseInt(match[0], 10) : 0;
};

const getUpgradeCommission = (subLevel: string, invLevel: string, depth: number): number => {
  if (depth !== 1) return 0;
  const subIdx = jobLevelToNum(subLevel);
  const invIdx = jobLevelToNum(invLevel);
  const minIdx = Math.min(subIdx, invIdx);
  if (minIdx <= 0) return 0;
  
  const rule = UP_LEVEL_RULES[minIdx - 1];
  if (!rule) return 0;
  
  return Number(rule.level1) || 0;
};

// Resilient helper to retrieve user document checking both phone prefix forms
async function getResilientUser(userId: string) {
  try {
    const { doc, getDoc } = await import('firebase/firestore');
    let ref = doc(db, 'users', userId);
    let snap = await getDoc(ref);
    if (snap.exists()) {
      return { ref, snap, data: snap.data() };
    }
    
    // Try alternative phone format (with or without leading zero)
    const alternativeId = userId.startsWith('0') ? userId.slice(1) : '0' + userId;
    ref = doc(db, 'users', alternativeId);
    snap = await getDoc(ref);
    if (snap.exists()) {
      return { ref, snap, data: snap.data() };
    }
  } catch (err) {
    console.warn("getResilientUser lookup failed:", err);
  }
  return null;
}

// Helper to award direct referral upgrade commission ONLY to the immediate inviter (no B/C levels)
async function fetchAndAwardUpgradeCommission(subordinateId: string, upgradeLevel: string) {
  try {
    const { updateDoc, increment, addDoc, collection, serverTimestamp } = await import('firebase/firestore');
    
    const subRes = await getResilientUser(subordinateId);
    if (!subRes) return;
    const subData = subRes.data;
    const inviterId = (subData?.invitedBy || '').trim();
    if (!inviterId) return;

    const inviterRes = await getResilientUser(inviterId);
    if (!inviterRes) return;
    const inviterRef = inviterRes.ref;
    const inviterData = inviterRes.data;
    const inviterLevel = inviterData?.currentLevel || 'Intern';
    const comm = getUpgradeCommission(upgradeLevel, inviterLevel, 1);
    if (comm > 0) {
      await updateDoc(inviterRef, {
        income: increment(comm),
        recommended: increment(comm)
      });
      await addDoc(collection(db, 'commissions'), {
        userId: inviterRef.id,
        amount: comm,
        type: 'team_upgrade',
        label: `Direct Referral Upgrade Bonus`,
        subordinatePhone: subData?.phoneNumber || 'Referral',
        timestamp: serverTimestamp()
      });
    }
  } catch (err) {
    console.warn("Error awarding direct referral commission:", err);
  }
}

// Helper to award daily task commission recursively up to 3 levels (A, B, C)
async function fetchAndAwardTaskCommission(subordinateId: string, subordinateLevel: string, taskSingleCommission: number) {
  try {
    const { updateDoc, increment, addDoc, collection, serverTimestamp } = await import('firebase/firestore');
    
    // Level 1 Inviter (A)
    const subRes = await getResilientUser(subordinateId);
    if (!subRes) return;
    const subData = subRes.data;
    const inviterA_Id = (subData?.invitedBy || '').trim();
    if (!inviterA_Id) return;

    // Load A
    const aRes = await getResilientUser(inviterA_Id);
    if (!aRes) return;
    const aRef = aRes.ref;
    const aData = aRes.data;
    const aLevel = aData?.currentLevel || 'Intern';
    // Must be at same or higher level than subordinate to earn task commission
    if (jobLevelToNum(aLevel) >= jobLevelToNum(subordinateLevel)) {
      const commA = taskSingleCommission * 0.05;
      await updateDoc(aRef, {
        income: increment(commA),
        teamTasks: increment(commA)
      });
      await addDoc(collection(db, 'commissions'), {
        userId: aRef.id,
        amount: commA,
        type: 'team_task',
        label: `Subordinate Task Commission`,
        subordinatePhone: subData?.phoneNumber || 'Subordinate',
        timestamp: serverTimestamp()
      });
    }

    // Level 2 Inviter (B)
    const inviterB_Id = (aData?.invitedBy || '').trim();
    if (!inviterB_Id) return;
    const bRes = await getResilientUser(inviterB_Id);
    if (!bRes) return;
    const bRef = bRes.ref;
    const bData = bRes.data;
    const bLevel = bData?.currentLevel || 'Intern';
    if (jobLevelToNum(bLevel) >= jobLevelToNum(subordinateLevel)) {
      const commB = taskSingleCommission * 0.03;
      await updateDoc(bRef, {
        income: increment(commB),
        teamTasks: increment(commB)
      });
      await addDoc(collection(db, 'commissions'), {
        userId: bRef.id,
        amount: commB,
        type: 'team_task',
        label: `Indirect Subordinate Task Commission`,
        subordinatePhone: subData?.phoneNumber || 'Subordinate',
        timestamp: serverTimestamp()
      });
    }

    // Level 3 Inviter (C)
    const inviterC_Id = (bData?.invitedBy || '').trim();
    if (!inviterC_Id) return;
    const cRes = await getResilientUser(inviterC_Id);
    if (!cRes) return;
    const cRef = cRes.ref;
    const cData = cRes.data;
    const cLevel = cData?.currentLevel || 'Intern';
    if (jobLevelToNum(cLevel) >= jobLevelToNum(subordinateLevel)) {
      const commC = taskSingleCommission * 0.01;
      await updateDoc(cRef, {
        income: increment(commC),
        teamTasks: increment(commC)
      });
      await addDoc(collection(db, 'commissions'), {
        userId: cRef.id,
        amount: commC,
        type: 'team_task',
        label: `Indirect Subordinate Task Commission`,
        subordinatePhone: subData?.phoneNumber || 'Subordinate',
        timestamp: serverTimestamp()
      });
    }
  } catch (err) {
    console.warn("Error awarding task commissions to upline:", err);
  }
}

export function checkEthiopianTimeLimit() {
  const now = new Date();
  // Ethiopia is in East Africa Time (EAT), which is UTC + 3 hours
  const utcHour = now.getUTCHours();
  const utcMin = now.getUTCMinutes();
  const eatHour = (utcHour + 3) % 24;
  const currentEATFormatted = `${String(eatHour).padStart(2, '0')}:${String(utcMin).padStart(2, '0')}`;

  // Time is unrestricted (24 hours a day for tasks and operations)
  return {
    isValid: true,
    currentTime: currentEATFormatted
  };
}

export default function App() {
  const [activePage, setActivePage] = useState<Page>('HOME');
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [currentJobLevel, setCurrentJobLevel] = useState<JobLevel>(JobLevel.INTERN);
  const [balance, setBalance] = useState({ income: 0.00, personal: 0.00, workDeposit: 0.00, recommended: 0.00, teamTasks: 0.00 });
  const [userStatus, setUserStatus] = useState<string>('active');
  const [userProfile, setUserProfile] = useState<{ phoneNumber?: string; fullName?: string; email?: string; avatarUrl?: string; avatarSeed?: string; createdAt?: string } | null>(null);
  const [showSupportOnSuspended, setShowSupportOnSuspended] = useState(false);
  const [signedContracts, setSignedContracts] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('earnova_signed_contracts');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn("Invalid signed contracts JSON ignored:", e);
    }
    return [];
  });
  const [investments, setInvestments] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('user_investments');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn("Invalid investments JSON ignored:", e);
    }
    return [];
  });
  
  // Shared WebAPK install state for direct one-tap installation
  const { isInstallable: isWebApkInstallable, isInstalled: isWebApkAlreadyInstalled } = useWebApkInstall();
  const [showInstallGuideModal, setShowInstallGuideModal] = useState(false);

  useEffect(() => {
    localStorage.setItem('user_investments', JSON.stringify(investments));
  }, [investments]);

  useEffect(() => {
    localStorage.setItem('earnova_signed_contracts', JSON.stringify(signedContracts));
  }, [signedContracts]);

  // Live reload detection mechanism to sync update immediately for all users
  useEffect(() => {
    let initialVersion: string | null = null;
    let isChecking = false;

    const checkVersion = async () => {
      if (isChecking) return;
      isChecking = true;
      try {
        const response = await fetch(apiUrl('/api/version'));
        if (response.ok) {
          const data = await response.json();
          if (data && data.version) {
            if (!initialVersion) {
              initialVersion = data.version;
            } else if (initialVersion !== data.version) {
              console.log("EarnOva App update detected! Automatically reloading to the latest build...", initialVersion, "->", data.version);
              window.location.reload();
            }
          }
        }
      } catch (err) {
        console.warn("Version check failed:", err);
      } finally {
        isChecking = false;
      }
    };

    checkVersion();
    const interval = setInterval(checkVersion, 8000); // Poll every 8 seconds
    window.addEventListener('focus', checkVersion);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', checkVersion);
    };
  }, []);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [showRechargeModal, setShowRechargeModal] = useState(false);
  const [showGiftBoxModal, setShowGiftBoxModal] = useState(false);
  const [showUnlockCodeModal, setShowUnlockCodeModal] = useState(false);
  const [showLuckyWheelModal, setShowLuckyWheelModal] = useState(false);
  const [showShareBalanceModal, setShowShareBalanceModal] = useState(false);
  const [showCommunityModal, setShowCommunityModal] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showWithdrawHistoryModal, setShowWithdrawHistoryModal] = useState(false);
  const [showTaskHistoryModal, setShowTaskHistoryModal] = useState(false);
  const [showFinancialRecordModal, setShowFinancialRecordModal] = useState(false);
  const [financialRecordInitialTab, setFinancialRecordInitialTab] = useState<'RECHARGE' | 'WITHDRAW' | 'BONUS' | 'COMMISSION' | null>(null);
  const [showPersonalInfoModal, setShowPersonalInfoModal] = useState(false);
  const [showAboutUsModal, setShowAboutUsModal] = useState(false);
  const [showSigningModal, setShowSigningModal] = useState<{ level: JobLevel, deposit: number } | null>(null);
  const [showAccountSettingsModal, setShowAccountSettingsModal] = useState<{ isOpen: boolean, initialView?: 'PASSWORD' | 'EMAIL' | 'PHONE' | 'AVATAR' }>({ isOpen: false });
  const [prefillAmount, setPrefillAmount] = useState<string | undefined>(undefined);
  const [currentLang, setCurrentLang] = useState<Language>('EN');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showAuthSetupNotice, setShowAuthSetupNotice] = useState(false);
  const [tasksClaimedToday, setTasksClaimedToday] = useState<number>(() => {
    const activeUserId = localStorage.getItem('earnova_logged_in_phone') || '';
    if (!activeUserId) return 0;
    const localProfilesStr = localStorage.getItem('earnova_local_profiles');
    if (localProfilesStr) {
      try {
        const localProfiles = JSON.parse(localProfilesStr);
        const data = localProfiles[activeUserId];
        const today = new Date().toDateString();
        if (data && data.lastTaskClaimDate === today) {
          return data.tasksClaimedToday || 0;
        }
      } catch (e) {}
    }
    const saved = localStorage.getItem(`tasksCompletedCount_${activeUserId}`);
    const date = localStorage.getItem(`taskCompletionDate_${activeUserId}`);
    const today = new Date().toDateString();
    if (date === today) {
      return saved ? parseInt(saved) : 0;
    }
    return 0;
  });

  useEffect(() => {
    const activeUserId = localStorage.getItem('earnova_logged_in_phone') || '';
    if (activeUserId) {
      localStorage.setItem(`tasksCompletedCount_${activeUserId}`, tasksClaimedToday.toString());
      localStorage.setItem(`taskCompletionDate_${activeUserId}`, new Date().toDateString());
      
      try {
        const localProfilesStr = localStorage.getItem('earnova_local_profiles');
        const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
        if (localProfiles[activeUserId]) {
          localProfiles[activeUserId].tasksClaimedToday = tasksClaimedToday;
          localProfiles[activeUserId].lastTaskClaimDate = new Date().toDateString();
          localStorage.setItem('earnova_local_profiles', JSON.stringify(localProfiles));
        }
      } catch (e) {}
    }
  }, [tasksClaimedToday]);

  // Advertising Popups State & Effects
  const [ads, setAds] = useState<any[]>([]);
  const [showAdPopup, setShowAdPopup] = useState(false);
  const [activeAd, setActiveAd] = useState<any>(null);
  const [adCountdown, setAdCountdown] = useState(10);

  // Pull-to-refresh Mechanism States & Event Handlers
  const [refreshKey, setRefreshKey] = useState(0);
  const [pulling, setPulling] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pullHeight, setPullHeight] = useState(0);
  const [startY, setStartY] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!scrollContainerRef.current) return;
    // Only allow pulling if we are at the very top of our scroll container
    if (scrollContainerRef.current.scrollTop === 0) {
      setStartY(e.touches[0].clientY);
      setPulling(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!pulling || refreshing) return;
    const currentY = e.touches[0].clientY;
    const diff = currentY - startY;

    if (diff > 0) {
      // Soft elastic scaling
      const dampedHeight = Math.min(100, Math.pow(diff, 0.8) * 1.8);
      setPullHeight(dampedHeight);
      
      // Stop Telegram or mobile browser elastic bouncing
      if (diff > 10 && e.cancelable) {
        e.preventDefault();
      }
    }
  };

  const handleTouchEnd = () => {
    if (!pulling || refreshing) return;
    setPulling(false);
    if (pullHeight > 55) {
      triggerPullRefresh();
    } else {
      setPullHeight(0);
    }
  };

  // Support click-and-drag for desktop testing & flexibility
  const handleMouseDown = (e: React.MouseEvent) => {
    if (!scrollContainerRef.current) return;
    if (scrollContainerRef.current.scrollTop === 0) {
      setStartY(e.clientY);
      setPulling(true);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!pulling || refreshing) return;
    const diff = e.clientY - startY;
    if (diff > 0) {
      const dampedHeight = Math.min(100, Math.pow(diff, 0.8) * 1.8);
      setPullHeight(dampedHeight);
    }
  };

  const handleMouseUp = () => {
    if (!pulling || refreshing) return;
    setPulling(false);
    if (pullHeight > 55) {
      triggerPullRefresh();
    } else {
      setPullHeight(0);
    }
  };

  const triggerPullRefresh = async () => {
    setRefreshing(true);
    setPullHeight(60);

    try {
      // 1. Clear session cache and local caches to enforce fetching fresh data from Firestore
      sessionStorage.removeItem('earnova_cached_ads');
      sessionStorage.removeItem('earnova_cached_payment_info');
      
      globalTasksCache = null;
      globalTasksLastFetchedAt = 0;
      globalHistoryCache = null;
      globalHistoryLastFetchedAt = 0;
      globalHistoryCachedUid = '';
      globalHistoryCachedClaimedCount = -1;

      const activeUserId = getUserDocId();
      if (activeUserId) {
        delete globalCompletedTaskIdsCache[activeUserId];
        delete globalCompletedLastFetchedAt[activeUserId];
        localStorage.removeItem(`earnova_historical_claimed_${activeUserId}`);
        localStorage.removeItem(`earnova_stats_history_${activeUserId}`);
        localStorage.removeItem(`earnova_cache_withdrawals_${activeUserId}`);
        localStorage.removeItem(`earnova_cache_recharges_${activeUserId}`);
      }

      // 2. Increment reload key to force clean, unmounted mount of pages and lists
      setRefreshKey(prev => prev + 1);

      // 3. Clear existing ads and trigger direct fetch to simulate visual progress
      const { collection, getDocs } = await import('firebase/firestore');
      const listSnap = await getDocs(collection(db, 'advertisements'));
      const list: any[] = [];
      listSnap.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() });
      });
      setAds(list);
      sessionStorage.setItem('earnova_cached_ads', JSON.stringify(list));

      // 4. Trigger premium Telegram feedback vibration
      try {
        if (WebApp?.HapticFeedback) {
          WebApp.HapticFeedback.notificationOccurred('success');
        }
      } catch (hapticErr) {}

      showNotification('App refreshed successfully!', 'success');
    } catch (err) {
      console.warn("Pull-to-refresh reload error:", err);
      showNotification('Refresh connection active', 'info');
    } finally {
      setTimeout(() => {
        setRefreshing(false);
        setPullHeight(0);
      }, 700);
    }
  };

  // Synchronize advertisements list from Firestore (real-time snapshot listener)
  useEffect(() => {
    const q = query(collection(db, 'advertisements'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: any[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() });
      });
      setAds(list);
      sessionStorage.setItem('earnova_cached_ads', JSON.stringify(list));
    }, (err) => {
      console.warn("Advertisements realtime onSnapshot error (using cache fallback):", err);
      const cached = sessionStorage.getItem('earnova_cached_ads');
      if (cached) {
        try {
          setAds(JSON.parse(cached));
        } catch (e) {}
      }
    });

    return () => unsubscribe();
  }, []);

  const playNextAd = () => {
    if (!activeAd || ads.length === 0) {
      setShowAdPopup(false);
      setActiveAd(null);
      return;
    }
    const currentIndex = ads.findIndex(a => a.id === activeAd.id);
    const nextIndex = currentIndex + 1;
    if (nextIndex < ads.length) {
      setActiveAd(ads[nextIndex]);
      setAdCountdown(10);
    } else {
      setShowAdPopup(false);
      setActiveAd(null);
    }
  };

  const triggerAd = (loadedAds?: any[]) => {
    const activeAds = loadedAds || ads;
    if (activeAds && activeAds.length > 0) {
      if (showAdPopup) return; // Already showing, don't overlap
      setActiveAd(activeAds[0]);
      setAdCountdown(10);
      setShowAdPopup(true);
    }
  };

  // 10-second automatic fadeout countdown timer
  useEffect(() => {
    let timer: any;
    if (showAdPopup && adCountdown > 0) {
      timer = setTimeout(() => {
        setAdCountdown(prev => prev - 1);
      }, 1000);
    } else if (showAdPopup && adCountdown === 0) {
      playNextAd();
    }
    return () => clearTimeout(timer);
  }, [showAdPopup, adCountdown, activeAd, ads]);

  // Trigger ad check when entering HOME tab
  useEffect(() => {
    if (activePage === 'HOME' && ads.length > 0 && !showAdPopup && !activeAd) {
      triggerAd(ads);
    }
  }, [ads, activePage]);

  useEffect(() => {
    // Handle deep links / start params on mount
    const startParam = WebApp.initDataUnsafe?.start_param;
    const activePhone = localStorage.getItem('earnova_logged_in_phone');

    if (activePhone) {
      console.log('Found local phone login session, launching immediately:', activePhone);
      setCurrentUser({ uid: activePhone, isAnonymous: true, isLocalPhoneUser: true });
      setIsLoadingAuth(false);
    } else {
      console.log('No local phone login session found.');
    }

    // Auth initialization (ran purely as a secondary background layer)
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setIsLoadingAuth(false);
      
      const currentActivePhone = localStorage.getItem('earnova_logged_in_phone');
      if (currentActivePhone) {
        // If they already have a local phone session, we do not override it
        setCurrentUser({ uid: currentActivePhone, isAnonymous: true, isLocalPhoneUser: true });
        return;
      }

      if (!user) {
        console.log('No active Firebase user session');
        setCurrentUser(null);
        return;
      }

      console.log('Firebase session is active:', user.uid);
      setCurrentUser(user);
    });

    if (startParam) {
      const p = startParam.toUpperCase();
      if (p === 'RECHARGE') setShowRechargeModal(true);
      else if (p === 'WITHDRAW') setShowWithdrawModal(true);
      else if (p === 'SUPPORT') setShowSupportModal(true);
      else if (['HOME', 'FUND', 'INCOME', 'TASK', 'PROFILE'].includes(p)) {
        setActivePage(p as Page);
      }
    }

    const onboardingDone = localStorage.getItem('earnova_onboarding_completed');
    if (!onboardingDone) {
      setShowOnboarding(true);
    }

    return () => {
      unsubAuth();
    };
  }, []);

  // Programmatically clean up anonymous guest users if the active user is an admin
  useEffect(() => {
    if (isUserAdmin()) {
      const cleanAnonymousGuests = async () => {
        try {
          const { collection, getDocs, deleteDoc, doc } = await import('firebase/firestore');
          const usersSnap = await getDocs(collection(db, 'users'));
          usersSnap.docs.forEach(async (d) => {
            const data = d.data();
            const isGuest = d.id.startsWith('guest_') || (data.phoneNumber || '').startsWith('guest_');
            if (isGuest) {
              try {
                await deleteDoc(doc(db, 'users', d.id));
                console.log(`Successfully cleaned up anonymous guest user: ${d.id}`);
              } catch (e) {
                console.warn(`Error cleaning up anonymous guest user ${d.id}:`, e);
              }
            }
          });
        } catch (err) {
          console.warn("Silent admin cleanup of guests failed:", err);
        }
      };
      // Delay slightly to prioritize core UI load
      const timeout = setTimeout(cleanAnonymousGuests, 3000);
      return () => clearTimeout(timeout);
    }
  }, []);

  useEffect(() => {
    let unsubUser: (() => void) | null = null;
    const userDocId = getUserDocId();

    if (userDocId) {
      // 1. Instantly bootstrap from local state to bypass Firestore reads/quotas & provide lightning-fast loading
      let localData: any = null;
      try {
        const localProfilesStr = localStorage.getItem('earnova_local_profiles');
        const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
        localData = localProfiles[userDocId];
        if (localData) {
          setUserProfile({
            phoneNumber: localData.phoneNumber || userDocId,
            fullName: localData.fullName || '',
            email: localData.email || '',
            avatarUrl: localData.avatarUrl || '',
            avatarSeed: localData.avatarSeed || '',
            createdAt: localData.createdAt || ''
          });
          setBalance({
            personal: localData.personal || 0,
            income: localData.income || 0,
            workDeposit: localData.workDeposit || 0,
            recommended: localData.recommended || 0,
            teamTasks: localData.teamTasks || 0
          });
          if (localData.currentLevel) {
            setCurrentJobLevel(localData.currentLevel as JobLevel);
          }
          if (localData.status) {
            setUserStatus(localData.status);
          }
          if (localData.signedContracts) {
            setSignedContracts(localData.signedContracts);
          }
          const todayString = new Date().toDateString();
          if (localData.lastTaskClaimDate === todayString) {
            setTasksClaimedToday(localData.tasksClaimedToday || 0);
          } else {
            setTasksClaimedToday(0);
          }
        }
      } catch (e) {
        console.warn("Error loading cached user profile:", e);
      }

      const userRef = doc(db, 'users', userDocId);
      const isGuestUser = userDocId.startsWith('guest_');
      if (!isGuestUser) {
        getDoc(userRef).then((snap) => {
          if (!snap.exists()) {
            setDoc(userRef, {
              personal: 0.00, // Onboarding welcome bonus claimed via tutorial screen
              income: 0.00,
              workDeposit: 0.00,
              status: 'active',
              currentLevel: JobLevel.INTERN,
              phoneNumber: userDocId
            }, { merge: true });
          }
        }).catch((docErr) => {
          console.warn("User document default init issue (ignored):", docErr);
        });
      }

      unsubUser = onSnapshot(userRef, (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          
          // Cache latest state in localStorage
          try {
            const profilesStr = localStorage.getItem('earnova_local_profiles');
            const profiles = profilesStr ? JSON.parse(profilesStr) : {};
            profiles[userDocId] = {
              ...(profiles[userDocId] || {}),
              ...data,
              phoneNumber: data.phoneNumber || userDocId
            };
            localStorage.setItem('earnova_local_profiles', JSON.stringify(profiles));
          } catch (e) {
            console.warn("Error caching user profile states:", e);
          }

          setUserProfile({
            phoneNumber: data.phoneNumber || userDocId,
            fullName: data.fullName || '',
            email: data.email || '',
            avatarUrl: data.avatarUrl || '',
            avatarSeed: data.avatarSeed || '',
            createdAt: data.createdAt || ''
          });
          if (data.personal !== undefined || data.income !== undefined || data.workDeposit !== undefined) {
            setBalance({
              personal: data.personal || 0,
              income: data.income || 0,
              workDeposit: data.workDeposit || 0,
              recommended: data.recommended || 0,
              teamTasks: data.teamTasks || 0
            });
          }
          if (data.currentLevel) {
            setCurrentJobLevel(data.currentLevel as JobLevel);
          }
          if (data.investments) {
            setInvestments(data.investments);
          }
          if (data.status) {
            setUserStatus(data.status);
          }
          if (data.signedContracts) {
            setSignedContracts(data.signedContracts);
          } else {
            setSignedContracts([]);
          }
          const todayString = new Date().toDateString();
          if (data.lastTaskClaimDate === todayString) {
            setTasksClaimedToday(data.tasksClaimedToday || 0);
          } else {
            setTasksClaimedToday(0);
          }
        } else {
          setUserProfile({
            phoneNumber: userDocId,
            fullName: '',
            email: ''
          });
        }
      }, (err) => {
        console.warn("User state snapshot hook warning (handled):", err);
      });
    } else {
      setUserProfile(null);
      setBalance({ income: 0.00, personal: 0.00, workDeposit: 0.00 });
      setCurrentJobLevel(JobLevel.INTERN);
      setSignedContracts([]);
      setUserStatus('active');
    }

    return () => {
      if (unsubUser) {
        unsubUser();
      }
    };
  }, [currentUser]);

  useEffect(() => {
    // Initialize WebApp
    WebApp.ready();
    WebApp.expand();
    
    // Set colors statically to preserve EarnOva Brand theme and ignore dynamic Telegram themes
    try {
      WebApp.setHeaderColor('#ffffff');
      WebApp.setBackgroundColor('#f9fafb');
    } catch (err) {
      console.error("Error setting Telegram webapp header colors:", err);
    }
    
    // Handle back button visibility & logic
    const isAnyModalOpen = showWithdrawModal || showRechargeModal || showSupportModal;
    
    const handleBack = () => {
      if (showWithdrawModal) setShowWithdrawModal(false);
      else if (showRechargeModal) {
        setShowRechargeModal(false);
        setPrefillAmount(undefined);
      }
      else if (showSupportModal) setShowSupportModal(false);
      else setActivePage('HOME');
    };

    if (activePage === 'HOME' && !isAnyModalOpen) {
      WebApp.BackButton.hide();
    } else {
      WebApp.BackButton.show();
      WebApp.BackButton.onClick(handleBack);
      return () => {
        WebApp.BackButton.offClick(handleBack);
      };
    }
  }, [activePage, showWithdrawModal, showRechargeModal, showSupportModal]);

  const t = (key: keyof typeof TRANSLATIONS['EN']) => {
    try {
      const lang = currentLang || 'EN';
      const dict = TRANSLATIONS[lang] || TRANSLATIONS['EN'];
      return dict[key] || TRANSLATIONS['EN'][key] || key;
    } catch (e) {
      console.warn("Translation failed for key:", key, e);
      return TRANSLATIONS['EN'][key] || key;
    }
  };

  const showNotification = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    if (type === 'success') {
      WebApp.HapticFeedback.notificationOccurred('success');
      return;
    }
    setNotification({ message, type });
    if (type === 'error') WebApp.HapticFeedback.notificationOccurred('error');
    setTimeout(() => setNotification(null), 3000);
  };

  const handleGiftReward = async (amount: number, code: string) => {
    // Increment local state balance
    setBalance(prev => ({ ...prev, income: (prev.income || 0) + amount }));

    // Add to Firestore database
    const userDocId = getUserDocId();
    if (userDocId) {
      const { doc, updateDoc, increment, addDoc, collection, serverTimestamp } = await import('firebase/firestore');
      const { db } = await import('./lib/firebase');
      const userRef = doc(db, 'users', userDocId);
      await updateDoc(userRef, {
        income: increment(amount)
      });
      await addDoc(collection(db, 'bonuses'), {
        userId: userDocId,
        amount: amount,
        type: 'gift_box',
        label: `Gift Code Redeemed: ${code.toUpperCase()}`,
        timestamp: serverTimestamp()
      });
    }
    showNotification(`Gift code ${code} redeemed! +${amount} ETB added to income balance.`, 'success');
  };

  const creditInviteGiftReward = async (rawCode: string): Promise<InviteGiftCreditResult> => {
    const activeUserId = getUserDocId();
    const activePhone =
      userProfile?.phoneNumber ||
      localStorage.getItem('earnova_logged_in_phone') ||
      activeUserId ||
      '';
    const usedKeys = getGlobalUsedInviteKeys();
    const verified = verifyGiftBonusCode(rawCode, activePhone, usedKeys);
    if (verified.ok === false) {
      return { ok: false, error: verified.reason };
    }

    const creditImmediately = isRegularUserLevel(currentJobLevel);
    const rewardAmount = Math.max(1, Number(verified.data.amount) || INVITE_BONUS_AMOUNT);
    const giftTag = verified.data.giftTag || 'INV';
    const rewardLabel =
      giftTag === 'INV'
        ? `12% Invite Bonus (${verified.data.inviteeName})`
        : `${giftTag} 12% Invite Bonus (${verified.data.inviteeName})`;

    const stored = await recordClaimedInviteGiftReward({
      inviterPhone: activePhone,
      dedupeKey: verified.data.dedupeKey,
      inviteeName: verified.data.inviteeName,
      inviteePhoneKey: verified.data.inviteePhoneKey,
      amount: rewardAmount,
      giftTag,
      creditImmediately,
    });

    if (!stored.ok) {
      return { ok: false, error: stored.reason || 'Reward already redeemed.' };
    }

    if (activeUserId) {
      try {
        const { doc, getDoc, setDoc, addDoc, collection, serverTimestamp } = await import('firebase/firestore');
        const { db } = await import('./lib/firebase');
        const userRef = doc(db, 'users', activeUserId);
        const uSnap = await getDoc(userRef);
        const uData = uSnap.exists() ? uSnap.data() : {};

        const currentRefCount = Number(uData.referralCount) || 0;
        const currentRefEarnings = Number(uData.referralEarnings) || 0;
        const currentPending = Number(uData.pendingInviteEarnings) || 0;
        const currentTotalEarnings = Number(uData.totalEarnings) || 0;
        const currentIncome = Number(uData.income) || 0;
        const refCountBump = giftTag === 'INV' ? 1 : 0;

        if (creditImmediately) {
          const nextIncome = currentIncome + rewardAmount;
          const nextRefEarnings = Math.max(currentRefEarnings + rewardAmount, stored.state.creditedInviteEarnings);
          const nextRefCount = Math.max(currentRefCount + refCountBump, stored.state.claimedRewards.filter(r => (r.giftTag || 'INV') === 'INV').length);
          const nextTotal = currentTotalEarnings + rewardAmount;
          await setDoc(userRef, {
            income: nextIncome,
            referralEarnings: nextRefEarnings,
            referralCount: nextRefCount,
            totalEarnings: nextTotal,
            pendingInviteEarnings: Math.max(currentPending, stored.state.pendingInviteEarnings),
          }, { merge: true });

          await addDoc(collection(db, 'transactions'), {
            userId: activeUserId,
            type: 'referral_bonus',
            amount: rewardAmount,
            status: 'approved',
            label: rewardLabel,
            timestamp: serverTimestamp(),
            createdAt: new Date().toISOString(),
          });
          await addDoc(collection(db, 'bonuses'), {
            userId: activeUserId,
            amount: rewardAmount,
            type: 'referral_bonus',
            label: rewardLabel,
            timestamp: serverTimestamp(),
          });

          globalHistoryLastFetchedAt = 0;
          setBalance(prev => ({
            ...prev,
            income: (prev.income || 0) + rewardAmount,
            recommended: (prev.recommended || 0) + rewardAmount,
          }));
          setUserProfile((prev: any) => prev ? {
            ...prev,
            income: nextIncome,
            referralEarnings: nextRefEarnings,
            referralCount: nextRefCount,
            totalEarnings: nextTotal,
          } : prev);
        } else {
          const nextPending = Math.max(currentPending + rewardAmount, stored.state.pendingInviteEarnings);
          const nextRefCount = Math.max(currentRefCount + refCountBump, stored.state.claimedRewards.filter(r => (r.giftTag || 'INV') === 'INV').length);
          await setDoc(userRef, {
            pendingInviteEarnings: nextPending,
            referralCount: nextRefCount,
          }, { merge: true });
          setUserProfile((prev: any) => prev ? {
            ...prev,
            pendingInviteEarnings: nextPending,
            referralCount: nextRefCount,
          } : prev);
        }
      } catch (err) {
        console.warn('Could not sync invite gift reward to store:', err);
      }
    }

    if (creditImmediately) {
      showNotification(`+${rewardAmount} ETB ${giftTag === 'INV' ? '12% invite bonus' : `${giftTag} 12% invite bonus`} added to your wallet!`, 'success');
      return {
        ok: true,
        status: 'credited',
        amount: rewardAmount,
        inviteeName: verified.data.inviteeName,
      };
    } else {
      showNotification(`+${rewardAmount} ETB locked — upgrade to Job 1 (Regular user) to unlock!`, 'info');
      return {
        ok: true,
        status: 'pending',
        amount: rewardAmount,
        inviteeName: verified.data.inviteeName,
      };
    }
  };

  const handleResetCycle = async (): Promise<{ ok: boolean; error?: string }> => {
    const activeUserId = getUserDocId();
    if (!activeUserId) return { ok: false, error: 'Please log in first.' };
    try {
      const { doc, getDoc, setDoc } = await import('firebase/firestore');
      const { db } = await import('./lib/firebase');
      const userRef = doc(db, 'users', activeUserId);
      const uSnap = await getDoc(userRef);
      const uData = uSnap.exists() ? uSnap.data() : {};
      const nextCycles = (Number(uData.completedCycles) || 0) + 1;
      const nowIso = new Date().toISOString();
      await setDoc(userRef, {
        completedCycles: nextCycles,
        lastCycleResetAt: nowIso,
        tasksClaimedToday: 0,
        lastTaskClaimDate: new Date().toDateString(),
      }, { merge: true });

      const today = new Date().toISOString().split('T')[0];
      localStorage.removeItem(`earnova_claimed_tasks_${activeUserId}_${today}`);
      localStorage.setItem(`tasksCompletedCount_${activeUserId}`, '0');
      setTasksClaimedToday(0);
      setUserProfile((prev: any) => prev ? {
        ...prev,
        completedCycles: nextCycles,
        lastCycleResetAt: nowIso,
        tasksClaimedToday: 0,
      } : prev);
      showNotification(`Cycle #${nextCycles + 1} started!`, 'success');
      return { ok: true };
    } catch (err) {
      console.error('Cycle reset error:', err);
      return { ok: false, error: 'Could not reset cycle.' };
    }
  };

  const handleLuckyWheelReward = async (amount: number, spinCost: number) => {
    // Update local state balance (subtract spin cost from personal, add won amount to income)
    setBalance(prev => ({ 
      ...prev, 
      personal: Math.max(0, (prev.personal || 0) - spinCost),
      income: (prev.income || 0) + amount
    }));

    // Add to Firestore database
    const userDocId = getUserDocId();
    if (userDocId) {
      const { doc, updateDoc, increment, addDoc, collection, serverTimestamp } = await import('firebase/firestore');
      const { db } = await import('./lib/firebase');
      const userRef = doc(db, 'users', userDocId);
      await updateDoc(userRef, {
        personal: increment(-spinCost),
        income: increment(amount)
      });
      if (amount > 0) {
        await addDoc(collection(db, 'bonuses'), {
          userId: userDocId,
          amount: amount,
          type: 'lucky_wheel',
          label: 'Lucky Spin Wheel Reward',
          timestamp: serverTimestamp()
        });
      }
    }
    if (amount > 0) {
      showNotification(`Won +${amount} ETB on Lucky Spin Wheel!`, 'success');
    } else {
      showNotification('Better luck next time!', 'info');
    }
  };

  const handleAction = (action: string) => {
    WebApp.HapticFeedback.impactOccurred('light');
    if (action === 'GIFT_BOX') {
      setShowGiftBoxModal(true);
      return;
    }
    if (action === 'UNLOCK_CODE') {
      setShowUnlockCodeModal(true);
      return;
    }
    if (action === 'LUCKY_WHEEL') {
      setShowLuckyWheelModal(true);
      return;
    }
    if (action === 'SHARE_BALANCE') {
      setShowShareBalanceModal(true);
      return;
    }
    if (action === 'Tutorial' || action === 'Take Onboarding Tour' || action === 'Onboarding tour' || action === 'Onboarding Tour') {
      setShowOnboarding(true);
      return;
    }
    if (action === 'RECHARGE') {
      setPrefillAmount(undefined);
      setShowRechargeModal(true);
      return;
    }
    if (action === 'WITHDRAW') {
      setShowWithdrawModal(true);
      return;
    }
    if (action === 'TEAM') {
      setShowTeamModal(true);
      return;
    }
    if (action === 'INVITATION' || action === 'INVITE' || action === 'Share EarnOva') {
      setShowInviteModal(true);
      return;
    }
    if (action === 'Withdrawal History' || action === 'Withdrawal Record' || action === t('withdrawal_record')) {
      setFinancialRecordInitialTab('WITHDRAW');
      setShowFinancialRecordModal(true);
      return;
    }
    if (action === 'Financial record' || action === 'Financial Record' || action === t('financial_record')) {
      setFinancialRecordInitialTab(null);
      setShowFinancialRecordModal(true);
      return;
    }
    if (action === 'Personal information') {
      setShowPersonalInfoModal(true);
      return;
    }
    if (action === 'About us') {
      setShowAboutUsModal(true);
      return;
    }
    if (action === 'Recharge History' || action === 'Recharge Record' || action === 'Daily statement') {
      setFinancialRecordInitialTab('RECHARGE');
      setShowFinancialRecordModal(true);
      return;
    }
    if (action === 'Profile') {
      setActivePage('PROFILE');
      return;
    }
    if (action === 'COMMUNITY') {
      setShowCommunityModal(true);
      return;
    }
    if (action === 'SUPPORT_CENTER' || action === 'TELEGRAM' || action === 'Support' || action === 'About us' || action === 'Help' || action === t('support_center') || action === 'Support Messages') {
      setShowSupportModal(true);
      return;
    }
    if (action === 'Settings' || action === 'Account Settings') {
      setShowAccountSettingsModal({ isOpen: true });
      return;
    }
    if (action === 'Change Password') {
      setShowAccountSettingsModal({ isOpen: true, initialView: 'PASSWORD' });
      return;
    }
    if (action === 'Update Email') {
      setShowAccountSettingsModal({ isOpen: true, initialView: 'EMAIL' });
      return;
    }
    if (action === 'Update Phone') {
      setShowAccountSettingsModal({ isOpen: true, initialView: 'PHONE' });
      return;
    }
    if (action === 'Change Avatar') {
      setShowAccountSettingsModal({ isOpen: true, initialView: 'AVATAR' });
      return;
    }
    if (action === 'Logout') {
      logoutUser();
      localStorage.removeItem('earnova_logged_in_phone');
      localStorage.removeItem('admin_console_activated');
      localStorage.removeItem('earnova_signed_contracts');
      setSignedContracts([]);
      auth.signOut();
      setCurrentUser(null);
      setUserStatus('active');
      setBalance({ income: 0.00, personal: 0.00, workDeposit: 0.00, recommended: 0.00, teamTasks: 0.00 });
      setCurrentJobLevel(JobLevel.INTERN);
      setActivePage('HOME' as Page);
      WebApp.HapticFeedback.notificationOccurred('success');
      setTimeout(() => {
        window.location.reload();
      }, 300);
      return;
    }
    if (action === 'View All Jobs') {
      setActivePage('INCOME' as Page);
      return;
    }
    if (action.startsWith('View Job ')) {
      setActivePage('TASKS' as Page);
      return;
    }
  };

  const handleWithdraw = async (amount: number, wallet: 'INCOME' | 'PERSONAL', details: any, keepOpen?: boolean): Promise<boolean | WithdrawResult> => {
    // Check Ethiopian time window (between 4 and 8 o'clock)
    const timeCheck = checkEthiopianTimeLimit();
    if (!timeCheck.isValid) {
      WebApp.HapticFeedback.notificationOccurred('error');
      alert(`Withdrawal requests are only allowed between 4 and 8 o'clock Ethiopian time (10:00 AM - 2:00 PM standard EAT, 4:00 AM - 8:00 AM, or 4:00 PM - 8:00 PM). Current Ethiopian Time: ${timeCheck.currentTime} EAT.`);
      return false;
    }

    const profileLevel = userProfile?.currentLevel;
    if (!isRegularUserLevel(currentJobLevel) || (profileLevel && !isRegularUserLevel(profileLevel))) {
      WebApp.HapticFeedback.notificationOccurred('error');
      showNotification(
        currentLang === 'AM'
          ? 'ገንዘብ ማውጣት የሚፈቀደው ለመደበኛ ተጠቃሚዎች (Job 1 ወይም ከዚያ በላይ) ብቻ ነው።'
          : 'Only regular users (Job 1 or higher) are allowed to withdraw. Please upgrade your level or contact customer service.',
        'error'
      );
      return false;
    }

    // 1. Local storage safeguard check
    const todayString = new Date().toDateString();
    const localLastWithdraw = localStorage.getItem('earnova_last_withdraw_date');
    if (localLastWithdraw === todayString) {
      WebApp.HapticFeedback.notificationOccurred('error');
      alert("daily withdrew finished Please contact customer service");
      return false;
    }

    // 2. Real-time Firestore database verification check
    if (getUserDocId()) {
      try {
        const { collection, getDocs, query, where, orderBy, limit } = await import('firebase/firestore');
        const { db } = await import('./lib/firebase');
        
        const q = query(
          collection(db, 'withdrawals'), 
          where('userId', '==', getUserDocId()),
          limit(50)
        );
        const querySnapshot = await getDocs(q);
        const docs = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
        docs.sort((a: any, b: any) => {
          const getMs = (val: any) => {
            if (!val) return 0;
            if (val.seconds !== undefined) return val.seconds * 1000 + (val.nanoseconds || 0) / 1000000;
            if (typeof val.toDate === 'function') return val.toDate().getTime();
            return new Date(val).getTime();
          };
          return getMs(b.timestamp) - getMs(a.timestamp);
        });
        
        const localToday = new Date();
        const localTodayStr = `${localToday.getFullYear()}-${localToday.getMonth() + 1}-${localToday.getDate()}`;
        
        let hasWithdrawnToday = false;
        docs.forEach((wData) => {
          if (wData.timestamp) {
            const wDate = wData.timestamp.toDate ? wData.timestamp.toDate() : new Date(wData.timestamp);
            if (wDate) {
              const wDateStr = `${wDate.getFullYear()}-${wDate.getMonth() + 1}-${wDate.getDate()}`;
              if (wDateStr === localTodayStr) {
                hasWithdrawnToday = true;
              }
            }
          }
        });

        if (hasWithdrawnToday) {
          localStorage.setItem('earnova_last_withdraw_date', todayString);
          WebApp.HapticFeedback.notificationOccurred('error');
          alert("daily withdrew finished Please contact customer service");
          return false;
        }
      } catch (error) {
        console.error("Error checking daily withdrawal limit:", error);
      }
    }

    WebApp.HapticFeedback.notificationOccurred('success');

    const { generateWithdrawalOrderCode } = await import('./utils/verificationEngine');
    const feeRate = wallet === 'INCOME' ? 0.1 : 0;
    const feeAmount = Math.round(amount * feeRate * 100) / 100;
    const netAmount = Math.round((amount - feeAmount) * 100) / 100;
    const userPhone = userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || getUserDocId() || '';
    const fullName = String(details.accountName || userProfile?.fullName || 'Member').trim();
    const generatedOrder = generateWithdrawalOrderCode({
      phone: userPhone,
      fullName,
      bankName: details.bankName || 'Unknown',
      accountNumber: details.accountNumber || '',
      wallet,
      amount,
      feeAmount,
      netAmount,
    });
    
    // Save to database if user is logged in
    if (getUserDocId()) {
      try {
        const { collection, addDoc, serverTimestamp, updateDoc, doc, increment } = await import('firebase/firestore');
        const { db } = await import('./lib/firebase');
        await addDoc(collection(db, 'withdrawals'), {
          amount,
          feeAmount,
          netAmount,
          status: 'pending',
          timestamp: serverTimestamp(),
          userId: getUserDocId(),
          userPhone,
          method: details.bankName || 'Unknown',
          bankName: details.bankName || '',
          accountNumber: details.accountNumber || '',
          accountName: fullName,
          wallet: wallet,
          orderCode: generatedOrder.code,
          orderRef: generatedOrder.ref,
          orderExpiryUnix: generatedOrder.expiryUnix,
          orderExpiresAtMs: generatedOrder.expiresAtMs,
        });

        // Deduct from user document (onSnapshot syncs balance immediately)
        await updateDoc(doc(db, 'users', getUserDocId()), {
          [wallet.toLowerCase()]: increment(-amount)
        });

        localStorage.setItem('earnova_last_withdraw_date', todayString);
      } catch (error) {
        console.error("Error saving withdrawal:", error);
      }
    } else {
      localStorage.setItem('earnova_last_withdraw_date', todayString);
      if (wallet === 'INCOME') {
        setBalance(prev => ({ ...prev, income: prev.income - amount }));
      } else {
        setBalance(prev => ({ ...prev, personal: prev.personal - amount }));
      }
    }

    if (!keepOpen) {
      setShowWithdrawModal(false);
    }
    showNotification(`Withdrawal order ${generatedOrder.ref} created! Send the code to Customer Service within 30 minutes.`, 'success');
    return {
      ok: true,
      orderCode: generatedOrder.code,
      orderRef: generatedOrder.ref,
      expiryUnix: generatedOrder.expiryUnix,
      orderData: generatedOrder.data,
    };
  };

  const handleClaimOnboardingBonus = async () => {
    const isClaimedLocal = localStorage.getItem('earnova_onboarding_bonus_claimed');
    if (isClaimedLocal === 'true') {
      console.log('Onboarding tutorial bonus already claimed locally');
      return;
    }

    try {
      const { doc, getDoc, updateDoc, increment, collection, addDoc, serverTimestamp } = await import('firebase/firestore');
      const userRef = doc(db, 'users', getUserDocId());
      const snap = await getDoc(userRef);
      
      let alreadyClaimed = false;
      if (snap.exists()) {
        const data = snap.data();
        if (data.onboardingClaimed) {
          alreadyClaimed = true;
        }
      }

      if (alreadyClaimed) {
        localStorage.setItem('earnova_onboarding_bonus_claimed', 'true');
        console.log('Onboarding tutorial bonus already claimed in Firestore');
        return;
      }

      // Add to local state (100 ETB welcome bonus)
      setBalance(prev => ({ ...prev, personal: prev.personal + REGISTER_BONUS_AMOUNT }));

      // Add to Firestore
      await updateDoc(userRef, {
        personal: increment(REGISTER_BONUS_AMOUNT),
        onboardingClaimed: true
      });

      await addDoc(collection(db, 'bonuses'), {
        userId: getUserDocId(),
        amount: REGISTER_BONUS_AMOUNT,
        type: 'onboarding',
        label: 'Welcome Registration Bonus',
        timestamp: serverTimestamp()
      });

      localStorage.setItem('earnova_onboarding_bonus_claimed', 'true');
      showNotification(
        currentLang === 'AM' 
          ? `እንኳን ደስ አላችሁ! የ ${REGISTER_BONUS_AMOUNT} ETB የምዝገባ ጉርሻ በግል ቦርሳዎ ውስጥ በስኬት ተቀምጧል።` 
          : `Congratulations! Welcome registration bonus of ${REGISTER_BONUS_AMOUNT} ETB has been added to your Personal Wallet!`, 
        'success'
      );
    } catch (err) {
      console.error("Error claiming onboarding tutorial bonus:", err);
      setBalance(prev => ({ ...prev, personal: prev.personal + REGISTER_BONUS_AMOUNT }));
      localStorage.setItem('earnova_onboarding_bonus_claimed', 'true');
    }
  };

  const handleRecharge = (amount: number) => {
    WebApp.HapticFeedback.notificationOccurred('success');
    // Balance update is now handled via admin approval later
    setShowRechargeModal(false);
    showNotification(`Recharge request of ETB ${amount} submitted for approval!`, 'success');
  };

  const handleJoinJob = (level: JobLevel, deposit: number) => {
    WebApp.HapticFeedback.impactOccurred('medium');
    
    // Prevent downgrades and joining current level
    const currentIdx = JOBS.findIndex(j => j.level === currentJobLevel);
    const targetIdx = JOBS.findIndex(j => j.level === level);

    if (targetIdx < currentIdx) {
      showNotification("You cannot downgrade your job level. Access is restricted to active or upgrade levels.", "error");
      return;
    }
    if (targetIdx === currentIdx) {
      if (!signedContracts.includes(level)) {
        setShowSigningModal({ level, deposit });
        return;
      }
      showNotification("This is already your active job level.", "info");
      return;
    }

    if (balance.personal < deposit) {
      showNotification(`Insufficient balance. Redirecting to recharge ${level}...`, 'info');
      setPrefillAmount(deposit.toString());
      setShowRechargeModal(true);
      return;
    }
    
    // Show signing modal instead of direct activation
    setShowSigningModal({ level, deposit });
  };

  const handleFinalSign = async () => {
    if (!showSigningModal) return;
    const { level, deposit } = showSigningModal;

    const upgradeBonusPct = Math.round(LEVEL_UPGRADE_BONUS_PERCENT * 100);
    const levelBonus = getLevelUpgradeBonus(deposit);

    try {
      // Find the previous level's deposit to refund
      const prevJob = JOBS.find(j => j.level === currentJobLevel);
      const prevDeposit = prevJob ? prevJob.deposit : 0;

      // Deduct new deposit, refund previous deposit, and add signup bonus to income
      setBalance(prev => ({
        ...prev,
        personal: Math.max(0, prev.personal - deposit + prevDeposit),
        income: prev.income + levelBonus,
        workDeposit: Math.max(0, prev.workDeposit + deposit - prevDeposit)
      }));
      setCurrentJobLevel(level);

      // Add to signed contracts tracking
      setSignedContracts(prev => {
        if (prev.includes(level)) return prev;
        return [...prev, level];
      });

      let releasedInviteAmount = 0;
      let generatedJobGiftAmount = 0;
      const activeUserId = getUserDocId();
      const activePhone =
        userProfile?.phoneNumber ||
        localStorage.getItem('earnova_logged_in_phone') ||
        activeUserId ||
        '';

      // Update Firestore if logged in
      if (activeUserId) {
        const { updateDoc, getDoc, setDoc, doc, increment, arrayUnion, addDoc, collection, serverTimestamp } = await import('firebase/firestore');
        const userRef = doc(db, 'users', activeUserId);
        await updateDoc(userRef, {
          personal: increment(-deposit + prevDeposit),
          income: increment(levelBonus),
          workDeposit: increment(deposit - prevDeposit),
          currentLevel: level,
          signedContracts: arrayUnion(level)
        });

        if (levelBonus > 0) {
          await addDoc(collection(db, 'bonuses'), {
            userId: activeUserId,
            amount: levelBonus,
            type: 'level_upgrade',
            label: `${level} Upgrade Bonus (${upgradeBonusPct}%)`,
            timestamp: serverTimestamp()
          });
        }

        // 1. Unlock ALL locked invitation / job-gift bonuses once the user becomes Regular (Job 1+)
        if (isRegularUserLevel(level)) {
          try {
            const released = await releasePendingInviteEarningsForPhone(activePhone);
            const freshSnap = await getDoc(userRef);
            const freshData = freshSnap.exists() ? freshSnap.data() : {};
            const storedPending = Number(freshData.pendingInviteEarnings) || 0;
            const adminMembers: any[] = Array.isArray(freshData.adminInvitedMembers)
              ? freshData.adminInvitedMembers
              : [];
            const releaseAmount = Math.max(released.releasedAmount, storedPending);

            if (releaseAmount > 0) {
              const updatedAdminMembers = adminMembers.map((m) =>
                m?.status === 'pending' ? { ...m, status: 'credited' } : m
              );
              const nextRefEarnings = (Number(freshData.referralEarnings) || 0) + releaseAmount;
              const nextTotalEarnings = (Number(freshData.totalEarnings) || 0) + releaseAmount;

              await setDoc(userRef, {
                income: increment(releaseAmount),
                referralEarnings: nextRefEarnings,
                totalEarnings: nextTotalEarnings,
                pendingInviteEarnings: 0,
                adminInvitedMembers: updatedAdminMembers,
              }, { merge: true });

              await addDoc(collection(db, 'transactions'), {
                userId: activeUserId,
                type: 'referral_bonus',
                amount: releaseAmount,
                status: 'approved',
                label: `Invite Bonus Unlocked (${level})`,
                timestamp: serverTimestamp(),
                createdAt: new Date().toISOString(),
              });
              await addDoc(collection(db, 'bonuses'), {
                userId: activeUserId,
                amount: releaseAmount,
                type: 'referral_bonus',
                label: `Invite Bonus Unlocked (${level})`,
                timestamp: serverTimestamp(),
              });

              releasedInviteAmount = releaseAmount;
              setBalance(prev => ({
                ...prev,
                income: prev.income + releaseAmount,
                recommended: prev.recommended + releaseAmount,
              }));
              setUserProfile((prev: any) => prev ? {
                ...prev,
                pendingInviteEarnings: 0,
                referralEarnings: nextRefEarnings,
                totalEarnings: nextTotalEarnings,
                adminInvitedMembers: updatedAdminMembers,
              } : prev);
            }
          } catch (relErr) {
            console.warn('Error releasing locked invite bonuses on upgrade:', relErr);
          }

          // 2. Generate 12% Job-Join Gift Code for the inviter (same cryptographic gift-code flow as invitation bonus)
          if (deposit > 0) {
            const inviteState = getInviteStateForPhone(activePhone);
            const inviterPhone = inviteState.verifiedInviterPhone || userProfile?.invitedBy || '';
            if (inviterPhone) {
              const tenPct = Math.max(1, Math.round(deposit * JOB_INVITE_GIFT_PERCENT));
              const giftCode = generateGiftBonusCode({
                inviterPhone,
                inviteePhone: activePhone,
                inviteeName: userProfile?.fullName || 'Member',
                amount: tenPct,
                giftTag: level,
              });
              await saveJobUpgradeGiftCode(activePhone, {
                jobLevel: level,
                deposit,
                amount: tenPct,
                code: giftCode,
                inviterName: inviteState.verifiedInviterName,
                inviterMaskedPhone: inviteState.verifiedInviterMaskedPhone,
                createdAt: new Date().toISOString(),
              });
              generatedJobGiftAmount = tenPct;
            }
          }
        }
      }

      setShowSigningModal(null);
      const extraUnlockMsg =
        releasedInviteAmount > 0 ? ` +ETB ${releasedInviteAmount} locked invite bonus unlocked!` : '';
      const extraGiftMsg =
        generatedJobGiftAmount > 0
          ? ` Open Gift page to send your inviter's one-time 12% (${generatedJobGiftAmount} ETB) bonus code (not deducted from your balance)!`
          : '';
      if (levelBonus > 0) {
        showNotification(
          `Activated ${level}! +ETB ${levelBonus.toLocaleString()} (${upgradeBonusPct}% upgrade bonus) added.${extraUnlockMsg}${extraGiftMsg}`,
          'success'
        );
      } else {
        showNotification(`Activated ${level}!${extraUnlockMsg}${extraGiftMsg}`, 'success');
      }
      if (generatedJobGiftAmount > 0) {
        setShowGiftBoxModal(true);
      }
    } catch (e) {
      console.error("Signing error:", e);
      showNotification("Error completing activation", "error");
    }
  };

  const handleInvest = async (name: string, mAmount: number, wallet: 'PERSONAL' | 'INCOME' = 'PERSONAL') => {
    WebApp.HapticFeedback.impactOccurred('medium');
    const walletKey = wallet === 'PERSONAL' ? 'personal' : 'income';
    const currentBalance = balance[walletKey] || 0;
    if (currentBalance < mAmount) {
      showNotification(`Insufficient balance in ${wallet === 'PERSONAL' ? 'personal' : 'income'} wallet to invest!`, 'error');
      return;
    }

    try {
      const selectedFund = INVESTMENTS.find(inv => inv.name === name);
      if (selectedFund) {
        if (mAmount < selectedFund.minDeposit || mAmount > selectedFund.maxDeposit) {
          showNotification(`Deposit for ${name} must be between ETB ${selectedFund.minDeposit.toLocaleString()} and ETB ${selectedFund.maxDeposit.toLocaleString()}.`, 'error');
          return;
        }
      }
      const term = selectedFund?.term || 7;
      const dailyProfit = selectedFund?.dailyProfit || 1.4;

      const newInvest = {
        id: Math.random().toString(36).substring(7).toUpperCase(),
        name: name,
        amount: mAmount,
        dailyProfit: dailyProfit,
        term: term,
        startDate: new Date().toISOString().split('T')[0],
        status: 'active',
        fundedBy: wallet
      };

      const updatedInvestments = [...investments, newInvest];

      // Update Local state
      setInvestments(updatedInvestments);
      setBalance(prev => ({
        ...prev,
        [walletKey]: Math.max(0, (prev[walletKey] || 0) - mAmount)
      }));

      // Update Firestore
      if (getUserDocId()) {
        const { updateDoc, doc, increment } = await import('firebase/firestore');
        await updateDoc(doc(db, 'users', getUserDocId()), {
          [walletKey]: increment(-mAmount),
          investments: updatedInvestments
        });
      }

      showNotification(`Successfully invested ETB ${mAmount.toLocaleString()} in ${name} using ${wallet === 'PERSONAL' ? 'Personal' : 'Income'} wallet!`, 'success');
    } catch (e) {
      console.error(e);
      showNotification("Error completing investment", "error");
    }
  };

  const handleTaskAction = async (title: string, commission: number, taskId?: string): Promise<boolean> => {
    // Check Ethiopian time window (between 4 and 8 o'clock)
    const timeCheck = checkEthiopianTimeLimit();
    if (!timeCheck.isValid) {
      WebApp.HapticFeedback.notificationOccurred('error');
      alert(`Tasks can only be completed between 4 and 8 o'clock Ethiopian time (10:00 AM - 2:00 PM standard EAT, 4:00 AM - 8:00 AM, or 4:00 PM - 8:00 PM). Current Ethiopian Time: ${timeCheck.currentTime} EAT.`);
      return false;
    }

    const isInternUser = currentJobLevel === JobLevel.INTERN || String(currentJobLevel).toUpperCase() === 'INTERN';
    if (isInternUser && userProfile?.createdAt) {
      const createdTime = new Date(userProfile.createdAt).getTime();
      const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
      if (Date.now() > createdTime + twoDaysMs) {
        WebApp.HapticFeedback.notificationOccurred('error');
        alert("Your 2-day free intern trial period has expired. Please upgrade your level to continue working and earning.");
        return false;
      }
    }

    // Strictly enforce reward amount based on the user's current level (not any custom commission from the task document)
    const matchedJob = JOBS.find(j => j.level === currentJobLevel) || JOBS[0];
    const actualCommission = matchedJob.eachOrder;

    const activeUserId = getUserDocId();
    if (activeUserId) {
      try {
        const { setDoc, arrayUnion, increment, addDoc, serverTimestamp } = await import('firebase/firestore');
        const userRef = doc(db, 'users', activeUserId);
        
        const nextClaimedToday = tasksClaimedToday + 1;
        const todayString = new Date().toDateString();
        const updatePayload: any = {
          income: increment(actualCommission),
          lastTaskClaimDate: todayString,
          tasksClaimedToday: nextClaimedToday
        };
        
        if (taskId) {
          updatePayload.completedTaskIds = arrayUnion(taskId);
        }
        
        // Use setDoc with merge true to handle users with local profiles whose document doesn't exist on Firestore yet
        await setDoc(userRef, updatePayload, { merge: true });

        // Record details in taskHistory collection
        await addDoc(collection(db, 'taskHistory'), {
          userId: activeUserId,
          taskId: taskId || null,
          taskTitle: title,
          commission: actualCommission,
          timestamp: serverTimestamp()
        });

        // Task-based referral commissions are disabled (direct referral upgrade bonus only).
        
        // Also save to global local storage as a fallback
        if (taskId) {
          const localHistKey = `earnova_historical_claimed_${activeUserId}`;
          let savedHist: string[] = [];
          try {
            const savedHistStr = localStorage.getItem(localHistKey);
            if (savedHistStr) savedHist = JSON.parse(savedHistStr);
          } catch {}
          if (!savedHist.includes(taskId)) {
            localStorage.setItem(localHistKey, JSON.stringify([...savedHist, taskId]));
          }
        }

        // Invite bonuses remain locked while Intern and auto-release upon upgrading to Job 1+ (Regular user).
        WebApp.HapticFeedback.notificationOccurred('success');
        showNotification(`${t('mission_claimed_msg')}! +ETB ${actualCommission}`, 'success');
        setBalance(prev => ({
          ...prev,
          income: prev.income + actualCommission,
        }));
        setTasksClaimedToday(nextClaimedToday);

        return true;
      } catch (err) {
        console.error("Error storing task progress to Firestore:", err);
        return false;
      }
    }
    return true;
  };

  const handleNavClick = (page: Page) => {
    WebApp.HapticFeedback.impactOccurred('light');
    if (page === 'TASK') {
      const isSigned = signedContracts.includes(currentJobLevel);
      if (!isSigned) {
        showNotification(
          currentLang === 'AM'
            ? 'ተግባራትን ለመክፈት መጀመሪያ በዋናው ገጽ ላይ ያለውን የሥራ ስምምነት መፈረም አለብዎት!'
            : 'You must sign the employment agreement for your level on the Home screen to unlock daily tasks!',
          'info'
        );
        setActivePage('HOME');
        return;
      }
    }
    setActivePage(page);
    if (page === 'HOME') {
      triggerAd();
    }
  };

  const handleInstallApp = async () => {
    if (WebApp?.HapticFeedback) {
      WebApp.HapticFeedback.impactOccurred('medium');
    }
    if (isWebApkAlreadyInstalled) {
      showNotification("Sunshine's Library is already installed on your device!", 'success');
      return;
    }
    if (isWebApkInstallable) {
      const outcome = await promptWebApkInstall();
      if (outcome === 'accepted') {
        showNotification("Sunshine's Library WebAPK is installing!", 'success');
        setShowInstallGuideModal(false);
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }
    setShowInstallGuideModal(true);
  };

  const renderPage = () => {
    switch (activePage) {
      case 'HOME':
        return <HomePage currentJobLevel={currentJobLevel} onJoinJob={handleJoinJob} handleAction={handleAction} t={t} signedContracts={signedContracts} currentLang={currentLang} />;
      case 'FUND':
        return <FundPage balance={balance} investments={investments} onInvest={handleInvest} handleAction={handleAction} t={t} />;
      case 'INCOME':
        return <IncomePage t={t} currentLang={currentLang} />;
      case 'TASK':
        return <TaskPage currentLevel={currentJobLevel} onTaskAction={handleTaskAction} tasksClaimedToday={tasksClaimedToday} currentUser={auth.currentUser} t={t} currentLang={currentLang} onShowHistory={() => setShowTaskHistoryModal(true)} createdAt={userProfile?.createdAt} />;
      case 'PROFILE':
        return (
          <ProfilePage 
            balance={balance} 
            currentJobLevel={currentJobLevel} 
            handleAction={handleAction} 
            t={t} 
            userPhone={userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || ''}
            fullName={userProfile?.fullName || 'Member'}
            onInstallApp={handleInstallApp}
            tasksClaimedToday={tasksClaimedToday}
            avatarSeed={userProfile?.avatarSeed || ''}
            createdAt={userProfile?.createdAt || ''}
            avatarUrl={userProfile?.avatarUrl || ''}
            creditScore={userProfile?.creditScore}
          />
        );
      default:
        return <HomePage currentJobLevel={currentJobLevel} onJoinJob={handleJoinJob} handleAction={handleAction} t={t} signedContracts={signedContracts} currentLang={currentLang} />;
    }
  };

  if (isLoadingAuth) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-[#0E1322] select-none gap-4 px-6 text-center">
        <div className="w-[88px] h-[88px] rounded-[22px] overflow-hidden shadow-2xl shadow-blue-600/35">
          <img src="/pwa-192x192.png" alt="Sunshine's Library" className="w-full h-full object-cover" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">Sunshine's Library</h1>
        <Loader2 className="w-5 h-5 text-blue-400 animate-spin mt-1" />
      </div>
    );
  }

  const isLocalStorageLoggedIn = !!localStorage.getItem('earnova_logged_in_phone');

  if (!currentUser || !isLocalStorageLoggedIn) {
    return (
      <LoginPage 
        currentLang={currentLang}
        setCurrentLang={setCurrentLang}
        t={t}
        onLoginSuccess={() => {
          // Trigger forced state refresh so the main screens are displayed immediately using local storage identity
          const activePhone = localStorage.getItem('earnova_logged_in_phone');
          setCurrentUser({ uid: activePhone, isAnonymous: true, isLocalPhoneUser: true });
        }}
      />
    );
  }

  if (userStatus === 'inactive') {
    return (
      <div className="flex flex-col items-center justify-center p-6 h-screen bg-neutral-950 text-white select-none">
        {showSupportOnSuspended ? (
          <div className="fixed inset-0 z-50 bg-[#0A0F1E] text-white">
            <div className="h-full flex flex-col">
              <div className="p-4 border-b border-white/5 flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-widest text-amber-500">Live Compliance Help</span>
                <button 
                  onClick={() => setShowSupportOnSuspended(false)}
                  className="p-2 hover:bg-white/5 rounded-full"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">
                <SupportCenter isOpen={showSupportOnSuspended} onClose={() => setShowSupportOnSuspended(false)} t={t} />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center max-w-sm">
            <div className="w-16 h-16 bg-rose-500/10 border border-rose-500/30 rounded-2xl flex items-center justify-center text-rose-500 mb-6 animate-pulse">
              <ShieldAlert size={32} />
            </div>
            <h2 className="text-xl font-black italic tracking-tighter uppercase text-white mb-2">Account Restricted</h2>
            <p className="text-[10px] font-black text-rose-400 uppercase tracking-[0.2em] mb-4">COMPLIANCE REVIEW UNDERWAY</p>
            <p className="text-xs text-neutral-400 leading-relaxed mb-8">
              {currentLang === 'AM' 
                ? 'ይህ አካውንት በህግና ደንብ መጣስ ምክንያት ለጊዜው ታግዷል። እባክዎን ማብራሪያ ለማግኘት የደንበኞች አገልግሎትን ያነጋግሩ።' 
                : "Your Sunshine's Library account has been temporarily locked or suspended due to a compliance verification review. Please contact support immediately to help restore access."}
            </p>
            <div className="flex flex-col gap-3 w-full max-w-xs">
              <button
                onClick={() => {
                  setShowSupportOnSuspended(true);
                  WebApp.HapticFeedback.impactOccurred('medium');
                }}
                className="w-full py-4 bg-rose-500 text-white rounded-2xl font-black uppercase text-xs tracking-widest active:scale-95 transition-all text-center font-bold"
              >
                Contact Support
              </button>
              <button
                onClick={() => {
                  logoutUser();
                  auth.signOut();
                  setCurrentUser(null);
                  localStorage.removeItem('earnova_logged_in_phone');
                  localStorage.removeItem('earnova_signed_contracts');
                  setSignedContracts([]);
                  setUserStatus('active');
                  WebApp.HapticFeedback.impactOccurred('light');
                }}
                className="w-full py-4 bg-white/5 border border-white/10 text-neutral-400 rounded-2xl font-black uppercase text-xs tracking-widest active:scale-95 transition-all text-center"
              >
                Switch Account
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-[#f9fafb] text-[#111827] font-sans overflow-hidden">
      <Header onAction={handleAction} currentLang={currentLang} setCurrentLang={setCurrentLang} t={t} />
      
      {/* Global Notification */}
      <AnimatePresence>
        {notification && notification.type !== 'success' && (
          <motion.div 
            key="global-notification"
            initial={{ opacity: 0, y: -50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -50 }}
            className={cn(
              "fixed top-20 left-4 right-4 z-[100] p-4 rounded-2xl shadow-2xl flex items-center gap-3 border backdrop-blur-md",
              notification.type === 'error' ? "bg-rose-500/90 text-white border-rose-400" :
              "bg-blue-600/90 text-white border-blue-400"
            )}
          >
            {notification.type === 'error' ? <Bell size={20} /> : <MessageCircle size={20} />}
            <p className="text-xs font-black uppercase tracking-tight">{notification.message}</p>
          </motion.div>
        )}
      </AnimatePresence>

      <main 
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="flex-1 overflow-y-auto relative select-none"
      >
        {/* Pull-to-refresh Visual Indicator */}
        <div 
          style={{ height: `${pullHeight}px` }} 
          className="overflow-hidden flex items-center justify-center bg-gray-50/80 border-b border-gray-200/30 transition-all duration-75 text-blue-600"
        >
          <div className="flex items-center gap-2">
            {refreshing ? (
              <Loader2 className="w-4 h-4 text-emerald-600 animate-spin" />
            ) : (
              <RefreshCw 
                className="w-4 h-4 text-blue-600 transition-transform duration-75" 
                style={{ transform: `rotate(${pullHeight * 5}deg)` }}
              />
            )}
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
              {refreshing ? 'Syncing App Data...' : pullHeight > 55 ? 'Release to Refresh' : 'Pull down to refresh'}
            </span>
          </div>
        </div>

        {activePage === 'INCOME' && (
          <div className="fixed inset-0 pointer-events-none select-none z-0">
            <img
              src={aboutBooksBg}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center opacity-35"
            />
            <div className="absolute inset-0 bg-white/30" />
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={`page-container-${activePage}-${refreshKey}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 min-h-full max-w-5xl mx-auto w-full"
          >
            {renderPage()}
          </motion.div>
        </AnimatePresence>
      </main>
      <BottomNav activePage={activePage} setActivePage={handleNavClick} t={t} />

      <AnimatePresence>
        {showWithdrawModal && (
          <motion.div key="withdraw-modal-wrapper" className="contents">
            <WithdrawModal 
              incomeBalance={balance.income}
              personalBalance={balance.personal} 
              onClose={() => setShowWithdrawModal(false)} 
              onWithdraw={handleWithdraw} 
              t={t}
              currentLang={currentLang}
              currentJobLevel={currentJobLevel}
              onContactSupport={() => {
                setShowWithdrawModal(false);
                setShowSupportModal(true);
              }}
              onOpenHistory={() => {
                setShowWithdrawModal(false);
                setFinancialRecordInitialTab('WITHDRAW');
                setShowFinancialRecordModal(true);
              }}
            />
          </motion.div>
        )}
        {showRechargeModal && (
          <motion.div key="recharge-modal-wrapper" className="contents">
            <RechargeModal 
              onClose={() => {
                setShowRechargeModal(false);
                setPrefillAmount(undefined);
              }} 
              onRecharge={handleRecharge} 
              initialAmount={prefillAmount}
              t={t}
              onContactSupport={() => {
                setShowRechargeModal(false);
                setPrefillAmount(undefined);
                setShowSupportModal(true);
              }}
              onOpenHistory={() => {
                setShowRechargeModal(false);
                setPrefillAmount(undefined);
                setFinancialRecordInitialTab('RECHARGE');
                setShowFinancialRecordModal(true);
              }}
            />
          </motion.div>
        )}
        {showSupportModal && (
          <motion.div key="support-modal-wrapper" className="contents">
            <SupportCenter 
              isOpen={showSupportModal} 
              onClose={() => setShowSupportModal(false)}
              t={t}
            />
          </motion.div>
        )}
        {showTeamModal && (
          <motion.div key="team-modal-wrapper" className="contents">
            <TeamModal 
              onClose={() => setShowTeamModal(false)}
              onInvite={() => setShowInviteModal(true)}
              t={t}
            />
          </motion.div>
        )}
        {showInviteModal && (
          <motion.div key="invite-modal-wrapper" className="contents">
            <InviteGiftSection
              mode="invitation"
              isOpen={showInviteModal}
              onClose={() => setShowInviteModal(false)}
              currentUser={{
                ...(userProfile || {}),
                id: getUserDocId() || currentUser?.uid,
                phoneNumber: userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || currentUser?.uid || '',
                currentLevel: currentJobLevel,
              }}
              tasksClaimedToday={tasksClaimedToday}
              taskCount={(JOBS.find(j => j.level === currentJobLevel) || JOBS[0]).dailyTasks || 5}
              currentLang={currentLang}
              onCreditInviteGiftReward={creditInviteGiftReward}
              onStandardGiftReward={handleGiftReward}
              onResetCycle={handleResetCycle}
              onOpenOrderCode={() => {
                setShowInviteModal(false);
                setShowUnlockCodeModal(true);
              }}
              onSwitchMode={(nextMode) => {
                if (nextMode === 'gift') {
                  setShowInviteModal(false);
                  setShowGiftBoxModal(true);
                }
              }}
            />
          </motion.div>
        )}
        {showAccountSettingsModal.isOpen && (
          <motion.div key="account-settings-modal-wrapper" className="contents">
            <AccountSettingsModal 
              onClose={() => setShowAccountSettingsModal({ isOpen: false })}
              t={t}
              initialView={showAccountSettingsModal.initialView}
              onInstallApp={handleInstallApp}
              onAvatarUpdated={(avatarUrl, avatarSeed) => {
                setUserProfile((prev) => ({ ...(prev || {}), avatarUrl, avatarSeed }));
                showNotification('Avatar updated!', 'success');
              }}
            />
          </motion.div>
        )}
        {showWithdrawHistoryModal && (
          <motion.div key="withdraw-history-modal-wrapper" className="contents">
            <WithdrawalHistoryModal 
              isOpen={showWithdrawHistoryModal}
              onClose={() => setShowWithdrawHistoryModal(false)}
              t={t}
              onContactSupport={() => {
                setShowWithdrawHistoryModal(false);
                setShowSupportModal(true);
              }}
            />
          </motion.div>
        )}
        {showTaskHistoryModal && (
          <motion.div key="task-history-modal-wrapper" className="contents">
            <TaskHistoryModal 
              isOpen={showTaskHistoryModal}
              onClose={() => setShowTaskHistoryModal(false)}
              t={t}
            />
          </motion.div>
        )}
        {showFinancialRecordModal && (
          <motion.div key="financial-record-modal-wrapper" className="contents">
            <FinancialRecordModal 
              isOpen={showFinancialRecordModal}
              onClose={() => setShowFinancialRecordModal(false)}
              balance={balance}
              currentJobLevel={currentJobLevel}
              t={t}
              initialTab={financialRecordInitialTab}
              userPhone={userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || ''}
              onRechargeVerified={(amount) => {
                showNotification(`Verified! +ETB ${amount.toLocaleString()} added to your Personal Wallet.`, 'success');
              }}
              onContactSupport={() => {
                setShowFinancialRecordModal(false);
                setShowSupportModal(true);
              }}
            />
          </motion.div>
        )}
        {showPersonalInfoModal && (
          <motion.div key="personal-info-modal-wrapper" className="contents">
            <PersonalInfoModal 
              isOpen={showPersonalInfoModal}
              onClose={() => setShowPersonalInfoModal(false)}
              userPhone={userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || ''}
              fullName={userProfile?.fullName || 'Member'}
              email={userProfile?.email || 'member@earnova.com'}
            />
          </motion.div>
        )}
        {showUnlockCodeModal && (
          <motion.div key="unlock-code-modal-wrapper" className="contents">
            <UnlockCodeRedeemModal
              isOpen={showUnlockCodeModal}
              onClose={() => setShowUnlockCodeModal(false)}
              userPhone={userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || ''}
            />
          </motion.div>
        )}
        {showAboutUsModal && (
          <motion.div key="about-us-modal-wrapper" className="contents">
            <AboutUsModal 
              isOpen={showAboutUsModal}
              onClose={() => setShowAboutUsModal(false)}
            />
          </motion.div>
        )}
        {showSigningModal && (
          <motion.div key="signing-modal-wrapper" className="contents">
            <SigningModal 
              level={showSigningModal.level}
              deposit={showSigningModal.deposit}
              onClose={() => setShowSigningModal(null)}
              onSign={handleFinalSign}
              t={t}
            />
          </motion.div>
        )}
        
        {/* EARNOVA High-Fidelity Installer Guidance Overlay */}
        {showInstallGuideModal && (
          <div className="fixed inset-0 z-[100005] flex items-center justify-center p-6 bg-black/85 backdrop-blur-md">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 30 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 30 }}
              className="relative w-full max-w-sm bg-[#0E1322] border border-blue-500/20 rounded-[32px] p-6 overflow-hidden text-center space-y-5 shadow-2xl"
            >
              {/* Accent header design */}
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-blue-600 via-amber-500 to-indigo-600" />
              
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-black text-blue-400 uppercase tracking-widest bg-blue-500/10 border border-blue-500/20 px-3 py-1 rounded-full">Secure Web App</span>
                <button 
                  onClick={() => setShowInstallGuideModal(false)}
                  className="p-1.5 bg-white/5 hover:bg-white/10 rounded-full text-gray-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-1.5 pt-2">
                <div className="w-16 h-16 rounded-2xl overflow-hidden mx-auto shadow-xl shadow-blue-500/20">
                  <img src="/pwa-192x192.png" alt="Sunshine's Library" className="w-full h-full object-cover" />
                </div>
                <h3 className="text-lg font-black italic text-white uppercase tracking-tight pt-1 leading-none">Sunshine's Library</h3>
                <p className="text-[10px] text-gray-400 uppercase tracking-wider font-bold">Install to your device for instant launch and premium access</p>
              </div>

              <ApkDownloadButton
                label="Install Sunshine's Library (WebAPK)"
                tone="dark"
                onInstalled={() => {
                  showNotification("Sunshine's Library WebAPK is installing!", 'success');
                  setShowInstallGuideModal(false);
                }}
                className="rounded-2xl py-3.5 text-[11px] font-black uppercase tracking-wider shadow-lg shadow-blue-500/20"
              />

              {/* Responsive custom instruction bento layout */}
              <div className="bg-white/5 border border-white/5 rounded-2xl p-4 text-left space-y-4">
                {/* Safari iOS Instructions Tab */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 bg-amber-500 text-[#090D1A] rounded-full flex items-center justify-center text-[10px] font-black font-sans shadow">1</span>
                    <p className="text-[10px] font-black text-gray-200 uppercase tracking-wider">Apple / iOS (Safari Browser)</p>
                  </div>
                  <div className="pl-7 space-y-1 text-[9.5px] text-gray-400 font-bold leading-normal">
                    <p className="flex items-start gap-1">
                      <span className="text-amber-400">●</span> 
                      <span>Tap the <span className="text-amber-405 font-black text-white">Share button</span> (square with upward arrow) in Safari bottom navigation.</span>
                    </p>
                    <p className="flex items-start gap-1">
                      <span className="text-amber-400">●</span> 
                      <span>Scroll the sharing options list and select <span className="text-amber-405 font-black text-white">"Add to Home Screen"</span>.</span>
                    </p>
                  </div>
                </div>

                {/* Android / Chrome Instructions Tab */}
                <div className="space-y-2 border-t border-white/5 pt-3">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 bg-blue-600 text-white rounded-full flex items-center justify-center text-[10px] font-black font-sans shadow">2</span>
                    <p className="text-[10px] font-black text-gray-200 uppercase tracking-wider">Android / Chrome Browser</p>
                  </div>
                  <div className="pl-7 space-y-1 text-[9.5px] text-gray-400 font-bold leading-normal">
                    <p className="flex items-start gap-1">
                      <span className="text-blue-400">●</span> 
                      <span>Tap the menu <span className="text-white font-black">(three vertical dots)</span> in Chrome's top right header.</span>
                    </p>
                    <p className="flex items-start gap-1">
                      <span className="text-blue-400">●</span> 
                      <span>Tap <span className="text-white font-black">"Add to Home Screen"</span> or <span className="text-white font-black">"Install App"</span> and confirm.</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="space-y-2 pt-2">
                <button 
                  onClick={() => setShowInstallGuideModal(false)}
                  className="w-full py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest active:scale-95 transition-all shadow-lg shadow-blue-500/20 cursor-pointer"
                >
                  Confirm & Close
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {showOnboarding && (
          <OnboardingTutorial 
            currentLang={currentLang}
            onClose={() => setShowOnboarding(false)}
            onPageChange={(p) => setActivePage(p as Page)}
            activePage={activePage}
            onClaimBonus={handleClaimOnboardingBonus}
          />
        )}

        {showAdPopup && activeAd && (
          <motion.div 
            key="ad-popup-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100000] flex items-center justify-center p-6 bg-gradient-to-tr from-[#050814]/98 via-[#0A0F24]/96 to-[#050814]/98 backdrop-blur-xl"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              transition={{ type: "spring", duration: 0.45 }}
              className="relative w-full max-w-[330px] bg-[#0E1322] border border-amber-500/30 rounded-[32px] overflow-hidden shadow-[0_0_50px_rgba(245,158,11,0.15)] flex flex-col mx-auto"
            >
              {/* Decorative Brand Top Bar Accent */}
              <div className="h-1 bg-gradient-to-r from-blue-600 via-amber-500 to-indigo-600 w-full" />

              {/* Close Countdown Header */}
              <div className="absolute top-4 right-4 z-50 flex items-center gap-2">
                <button 
                  onClick={() => {
                    playNextAd();
                    if (WebApp?.HapticFeedback) {
                      WebApp.HapticFeedback.impactOccurred('light');
                    }
                  }}
                  className="bg-black/70 hover:bg-black/90 text-white px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest border border-amber-500/25 flex items-center gap-1.5 backdrop-blur-md shadow-lg active:scale-95 transition-all cursor-pointer"
                >
                  <span className="text-gray-300">Skip</span>
                  <span className="bg-gradient-to-r from-amber-500 to-amber-400 text-[#0A0F1E] text-[9.5px] w-4.5 h-4.5 rounded-full flex items-center justify-center font-black shadow-inner">
                    {adCountdown}s
                  </span>
                </button>
              </div>

              {/* Banner Area */}
              <div className="relative aspect-[3/4] w-full bg-gradient-to-b from-[#0F1322] to-[#070A13] flex items-center justify-center overflow-hidden p-3">
                <div className="absolute inset-0 bg-radial-gradient from-blue-600/10 to-transparent opacity-50 pointer-events-none" />
                <img 
                  src={activeAd.imageUrl} 
                  alt="Advertisement Banner" 
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain select-none pointer-events-none rounded-2xl border border-white/5 shadow-inner"
                />
                
                {/* Subtle base gradient */}
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0E1322] to-transparent pointer-events-none" />
              </div>

              {/* Action and Close controls */}
              <div className="p-5 bg-gradient-to-b from-[#0E1322] to-[#0A0F1E] space-y-4 text-center">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/20 px-2.5 py-0.5 rounded-full">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    <span className="text-[8px] font-black text-amber-500 uppercase tracking-[0.2em] leading-none">Official Sponsor</span>
                  </div>
                  <h4 className="text-xs font-black text-white uppercase tracking-tight italic">Ecosystem Partner Promotion</h4>
                </div>

                <div className="pt-1">
                  <button 
                    onClick={() => {
                      playNextAd();
                      if (WebApp?.HapticFeedback) {
                        WebApp.HapticFeedback.impactOccurred('light');
                      }
                    }}
                    className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 rounded-[20px] text-[9.5px] font-black uppercase tracking-widest transition-all active:scale-95 cursor-pointer font-sans"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}

        {showGiftBoxModal && (
          <motion.div key="gift-box-modal-wrapper" className="contents">
            <InviteGiftSection
              mode="gift"
              isOpen={showGiftBoxModal}
              onClose={() => setShowGiftBoxModal(false)}
              currentUser={{
                ...(userProfile || {}),
                id: getUserDocId() || currentUser?.uid,
                phoneNumber: userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || currentUser?.uid || '',
                currentLevel: currentJobLevel,
              }}
              tasksClaimedToday={tasksClaimedToday}
              taskCount={(JOBS.find(j => j.level === currentJobLevel) || JOBS[0]).dailyTasks || 5}
              currentLang={currentLang}
              onCreditInviteGiftReward={creditInviteGiftReward}
              onStandardGiftReward={handleGiftReward}
              onResetCycle={handleResetCycle}
              onOpenOrderCode={() => {
                setShowGiftBoxModal(false);
                setShowUnlockCodeModal(true);
              }}
              onSwitchMode={(nextMode) => {
                if (nextMode === 'invitation') {
                  setShowGiftBoxModal(false);
                  setShowInviteModal(true);
                }
              }}
            />
          </motion.div>
        )}

        {showLuckyWheelModal && (
          <motion.div key="lucky-wheel-modal-wrapper" className="contents">
            <LuckyWheelModal 
              isOpen={showLuckyWheelModal}
              onClose={() => setShowLuckyWheelModal(false)}
              personalBalance={balance.personal}
              onReward={handleLuckyWheelReward}
              t={t}
            />
          </motion.div>
        )}

        {showCommunityModal && (
          <motion.div key="community-modal-wrapper" className="contents">
            <CommunityModal
              isOpen={showCommunityModal}
              onClose={() => setShowCommunityModal(false)}
            />
          </motion.div>
        )}

        {showShareBalanceModal && (
          <motion.div key="share-balance-modal-wrapper" className="contents">
            <ShareBalanceModal 
              isOpen={showShareBalanceModal}
              onClose={() => setShowShareBalanceModal(false)}
              personalBalance={balance.personal}
              incomeBalance={balance.income}
              currentUserPhone={userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || ''}
              currentJobLevel={currentJobLevel}
              onShareSuccess={(amount, fee, sourceWallet) => {
                setBalance(prev => {
                  if (sourceWallet === 'income') {
                    return {
                      ...prev,
                      income: Math.max(0, (prev.income || 0) - (amount + fee))
                    };
                  } else {
                    return {
                      ...prev,
                      personal: Math.max(0, (prev.personal || 0) - (amount + fee))
                    };
                  }
                });
                showNotification(`Balance code generated for ETB ${amount.toFixed(2)}! Share it so receiver can claim.`, 'success');
              }}
              onClaimSuccess={(amount) => {
                setBalance(prev => ({
                  ...prev,
                  income: (prev.income || 0) + amount
                }));
                showNotification(`Claimed +ETB ${amount.toFixed(2)} into your Income Wallet!`, 'success');
              }}
              t={t}
            />
          </motion.div>
        )}
      </AnimatePresence>
      <WhiteScreenLockoutOverlay
        userPhone={userProfile?.phoneNumber || localStorage.getItem('earnova_logged_in_phone') || ''}
      />
    </div>
  );
}

function Header({ onAction, currentLang, setCurrentLang, t }: { onAction: (a: string) => void, currentLang: Language, setCurrentLang: (l: Language) => void, t: any }) {
  const [showLangs, setShowLangs] = useState(false);
  const langs: { id: Language; label: string }[] = [
    { id: 'EN', label: 'English' },
    { id: 'AM', label: 'አማርኛ' },
    { id: 'OR', label: 'Afaan Oromoo' },
    { id: 'SO', label: 'Af-Soomaali' },
  ];

  return (
    <header className="flex-shrink-0 z-[60] bg-white/95 backdrop-blur-md border-b border-slate-200/70">
      <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0 shrink">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center overflow-hidden shadow-sm shrink-0">
          <img src="/pwa-192x192.png" alt="Sunshine's Library" className="w-full h-full object-cover" />
        </div>
        <span className="text-slate-900 font-bold text-[17px] sm:text-lg tracking-tight whitespace-nowrap truncate">Sunshine's Library</span>
      </div>
      <div className="flex items-center relative shrink-0">
        <button 
          type="button"
          onClick={() => setShowLangs(!showLangs)} 
          className="min-w-[40px] min-h-[40px] p-2 bg-slate-50 rounded-full text-slate-600 hover:text-blue-600 hover:bg-blue-50 active:scale-95 transition-colors border border-slate-200/70 flex items-center justify-center"
          title="Change language"
          aria-label="Change language"
        >
          <Globe size={18} />
        </button>

        <AnimatePresence>
          {showLangs && (
            <motion.div key="lang-selector-group">
              <motion.div 
                key="lang-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowLangs(false)}
                className="fixed inset-0 z-[-1]" 
              />
              <motion.div 
                key="lang-dropdown"
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute top-full right-0 mt-2 bg-white rounded-2xl shadow-2xl border border-gray-100 p-2 min-w-[140px] z-[70]"
              >
                {langs.map((l) => (
                  <button
                    key={`lang-item-${l.id}`}
                    onClick={() => {
                      setCurrentLang(l.id);
                      setShowLangs(false);
                    }}
                    className={cn(
                      "w-full text-left px-4 py-2 rounded-xl text-xs font-black uppercase tracking-tight transition-colors",
                      currentLang === l.id ? "bg-blue-600 text-white" : "hover:bg-blue-50 text-gray-700"
                    )}
                  >
                    {l.label}
                  </button>
                ))}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      </div>
    </header>
  );
}

function BottomNav({ activePage, setActivePage, t }: { activePage: Page, setActivePage: (p: Page) => void, t: any }) {
  const navItems: { id: Page; label: string; icon: typeof HomeIcon }[] = [
    { id: 'HOME', label: t('nav_home'), icon: HomeIcon },
    { id: 'FUND', label: t('nav_fund'), icon: Wallet },
    { id: 'INCOME', label: t('nav_income'), icon: TrendingUp },
    { id: 'TASK', label: t('nav_mission'), icon: CheckSquare },
    { id: 'PROFILE', label: t('nav_profile'), icon: User },
  ];

  return (
    <nav className="flex-shrink-0 bg-white/95 backdrop-blur-md border-t border-slate-200/70 pt-2 pb-[calc(8px+env(safe-area-inset-bottom,0px))] z-50">
      <div className="max-w-5xl mx-auto w-full flex items-center justify-around px-2">
        {navItems.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              type="button"
              key={`nav-${item.id}`}
              id={`nav-${item.id}`}
              onClick={() => setActivePage(item.id)}
              className={cn(
                "flex flex-col items-center justify-center gap-1 min-w-[60px] min-h-[44px] px-2 rounded-xl transition-colors duration-150 whitespace-nowrap",
                isActive ? "text-blue-600" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <item.icon size={20} strokeWidth={isActive ? 2.4 : 1.9} />
              <span className={cn("text-[10px] tracking-tight", isActive ? "font-bold" : "font-medium")}>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function BannerCarousel({ t }: { t: any }) {
  const slides = React.useMemo(
    () => [
      {
        badge: 'Book Rating Library',
        title: 'Rate Bestselling Books',
        subtitle: 'Read, review top titles, and earn daily rewards.',
        bg: 'from-[#0f1f3d] via-[#1b3158] to-[#0b1326]',
        books: [buildGeneratedBook(0, 22), buildGeneratedBook(1, 22), buildGeneratedBook(2, 22)],
      },
      {
        badge: 'Global Fiction & Sci-Fi',
        title: 'Iconic Stories Worldwide',
        subtitle: 'Explore acclaimed novels and share your rating.',
        bg: 'from-[#0c3528] via-[#154c3b] to-[#071f17]',
        books: [buildGeneratedBook(3, 22), buildGeneratedBook(11, 22), buildGeneratedBook(20, 22)],
      },
      {
        badge: 'Timeless Classics',
        title: 'Wisdom Across Centuries',
        subtitle: 'Curated philosophy, history, and classic masterpieces.',
        bg: 'from-[#4d1220] via-[#6b1a2c] to-[#260910]',
        books: [buildGeneratedBook(6, 22), buildGeneratedBook(36, 22), buildGeneratedBook(28, 22)],
      },
      {
        badge: 'Wealth & Strategy',
        title: 'Build Smarter Habits',
        subtitle: 'Top finance, business, and leadership book covers.',
        bg: 'from-[#1e1b4b] via-[#312e81] to-[#11102a]',
        books: [buildGeneratedBook(5, 22), buildGeneratedBook(8, 22), buildGeneratedBook(27, 22)],
      },
    ],
    []
  );

  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % slides.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [slides.length]);

  const activeSlide = slides[currentIndex];

  return (
    <div className="relative h-52 sm:h-64 rounded-2xl overflow-hidden shadow-md border border-slate-200/60 bg-slate-900">
      <AnimatePresence mode="wait">
        <motion.div
          key={`banner-slide-${currentIndex}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.45 }}
          className={cn('absolute inset-0 bg-gradient-to-br flex items-center justify-between px-5 sm:px-8 gap-3', activeSlide.bg)}
        >
          {/* Decorative soft glow */}
          <div className="absolute -right-10 -top-10 w-56 h-56 rounded-full bg-white/10 blur-3xl pointer-events-none" />
          <div className="absolute -left-12 -bottom-12 w-48 h-48 rounded-full bg-blue-400/10 blur-3xl pointer-events-none" />

          {/* Left Copy */}
          <div className="relative z-10 max-w-[52%] sm:max-w-[55%] space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
              {activeSlide.badge}
            </p>
            <h1 className="text-lg sm:text-2xl font-serif font-bold text-white leading-tight text-balance">
              {activeSlide.title}
            </h1>
            <p className="text-slate-200/85 text-[11px] sm:text-sm leading-snug line-clamp-2">
              {activeSlide.subtitle}
            </p>
          </div>

          {/* Right Fanned Real Book Covers */}
          <div className="relative z-10 flex items-end justify-end shrink-0 w-[46%] sm:w-[42%] h-[145px] sm:h-[185px]">
            <div className="w-[62px] sm:w-[82px] -rotate-12 -mr-5 sm:-mr-6 mb-1.5 opacity-90 shadow-xl">
              <BookCoverArt book={activeSlide.books[0]} size="grid" className="rounded-md border border-white/15" />
            </div>
            <div className="w-[74px] sm:w-[98px] z-20 shadow-2xl -mb-1">
              <BookCoverArt book={activeSlide.books[1]} size="featured" className="rounded-md border border-white/25" />
            </div>
            <div className="w-[62px] sm:w-[82px] rotate-12 -ml-5 sm:-ml-6 mb-1.5 opacity-90 shadow-xl">
              <BookCoverArt book={activeSlide.books[2]} size="grid" className="rounded-md border border-white/15" />
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="absolute bottom-3 left-5 flex items-center gap-2 z-20">
        {slides.map((_, i) => (
          <button
            type="button"
            key={`slogan-dot-${i}`}
            aria-label={`Go to slide ${i + 1}`}
            onClick={() => setCurrentIndex(i)}
            className={cn(
              'h-1.5 rounded-full transition-all duration-200 cursor-pointer',
              i === currentIndex ? 'w-6 bg-white' : 'w-2 bg-white/40 hover:bg-white/70'
            )}
          />
        ))}
      </div>
    </div>
  );
}

function HomePage({ currentJobLevel, onJoinJob, handleAction, t, signedContracts = [], currentLang }: { currentJobLevel: JobLevel, onJoinJob: (l: JobLevel, d: number) => void, handleAction: (a: string) => void, t: any, signedContracts?: string[], currentLang: string }) {
  return (
    <div className="px-4 sm:px-6 space-y-6 pt-5 pb-10">
      <BannerCarousel t={t} />

      {/* Notice */}
      <div className="w-full text-left bg-white rounded-xl p-3 flex items-center gap-3 border border-slate-200/80">
        <div className="text-blue-600 shrink-0">
          <Bell size={18} />
        </div>
        <div className="flex-1 overflow-hidden whitespace-nowrap">
          <p className="text-slate-700 text-xs font-medium animate-marquee">
            {t('alert_msg')}
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5 sm:gap-3">
        {[
          { label: 'RECHARGE', icon: ArrowUpCircle, color: 'bg-blue-600', tKey: 'btn_recharge' },
          { label: 'WITHDRAW', icon: ArrowDownCircle, color: 'bg-indigo-600', tKey: 'btn_withdraw' },
          { label: 'TEAM', icon: Users, color: 'bg-emerald-600', tKey: 'income_team_size' },
          { label: 'Financial Record', icon: ScrollText, color: 'bg-teal-600', tKey: 'financial_record' },
          { label: 'GIFT_BOX', icon: Gift, color: 'bg-rose-600', tKey: 'gift_box' },
          { label: 'LUCKY_WHEEL', icon: Disc, color: 'bg-amber-600', tKey: 'lucky_wheel' },
          { label: 'SHARE_BALANCE', icon: Share2, color: 'bg-violet-600', tKey: 'share_balance' },
          { label: 'COMMUNITY', icon: Send, color: 'bg-sky-500', tKey: 'community_support' },
        ].map((action, idx) => (
          <button
            type="button"
            key={`quick-action-${action.label}-${idx}`}
            onClick={() => handleAction(action.label)}
            className="flex flex-col items-center gap-2 p-2 rounded-xl hover:bg-white transition-colors group min-h-[44px]"
          >
            <div className={cn("w-11 h-11 rounded-xl flex items-center justify-center text-white shadow-sm transition-transform duration-150 group-active:scale-95", action.color)}>
              <action.icon size={20} />
            </div>
            <span className="text-[11px] font-medium text-slate-700 text-center leading-tight line-clamp-1">
              {action.tKey ? t(action.tKey as any) : action.label}
            </span>
          </button>
        ))}
      </div>

      {/* Job Levels */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-slate-950 tracking-tight">{t('profile_level')}</h2>
          <button
            type="button"
            onClick={() => handleAction('View All Jobs')}
            className="text-blue-700 hover:text-blue-900 font-bold text-xs whitespace-nowrap underline underline-offset-2"
          >
            {t('nav_income')}
          </button>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {JOBS.map((job) => {
            const jobIndex = JOBS.findIndex(j => j.level === job.level);
            const currentIndex = JOBS.findIndex(j => j.level === currentJobLevel);
            const isPrevious = jobIndex < currentIndex;
            const isSigned = signedContracts.includes(job.level);

            const ropeColorMap: Record<string, string> = {
              '0': 'rope-amber',
              '1': 'rope-orange',
              '2': 'rope-blue',
              '3': 'rope-emerald',
              '4': 'rope-rose',
              '5': 'rope-sky',
              '6': 'rope-purple',
              '7': 'rope-indigo',
              '8': 'rope-fuchsia',
              '9': 'rope-pink',
              '10': 'rope-gold',
            };
            const ropeColorClass = isPrevious
              ? 'rope-strip-static'
              : (ropeColorMap[job.id] || 'rope-blue');

            return (
              <div 
                key={`home-job-${job.id}`} 
                className={cn(
                  "rounded-2xl relative overflow-hidden border-2 transition-colors duration-150 flex flex-col justify-between",
                  isPrevious
                    ? "bg-slate-200 border-slate-400"
                    : "bg-white border-slate-300 hover:border-slate-900 shadow-sm"
                )}
              >
                <div className="p-4 sm:p-5 flex flex-col justify-between gap-4 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className={cn(
                        "text-xl font-extrabold tracking-tight leading-none",
                        isPrevious ? "text-slate-700" : job.color
                      )}>
                        {job.level}
                      </h3>
                      <p className={cn(
                        "text-xs font-semibold mt-1.5 tabular-nums",
                        isPrevious ? "text-slate-700" : "text-slate-700"
                      )}>
                        {job.dailyTasks} {t('daily_tasks').toLowerCase()} · <span className="text-slate-950 font-bold">ETB {job.eachOrder}</span> each
                      </p>
                    </div>
                    <span className={cn(
                      "text-xs font-extrabold tabular-nums px-2.5 py-1 rounded-lg border",
                      isPrevious
                        ? "bg-slate-300 border-slate-400 text-slate-800"
                        : "bg-slate-950 border-slate-950 text-white"
                    )}>
                      {job.deposit === 0 ? 'FREE' : `ETB ${job.deposit.toLocaleString()}`}
                    </span>
                  </div>

                  <div className={cn(
                    "pt-3 border-t flex items-center justify-between gap-3",
                    isPrevious ? "border-slate-400" : "border-slate-300"
                  )}>
                    <span className="text-xs font-semibold text-slate-700 tabular-nums">
                      {t('balance_work')}: <strong className="text-slate-950 font-extrabold">ETB {job.deposit.toLocaleString()}</strong>
                    </span>
                    {isPrevious ? (
                      <button 
                        type="button"
                        disabled 
                        className="bg-slate-300 text-slate-800 border border-slate-400 px-3.5 py-2 rounded-lg font-bold text-xs cursor-not-allowed whitespace-nowrap min-h-[38px]"
                      >
                        {t('btn_inaccessible_unused')}
                      </button>
                    ) : isSigned ? (
                      <button 
                        type="button"
                        onClick={() => handleAction(`View Job ${job.level}`)} 
                        className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 rounded-lg font-bold text-xs active:scale-[0.98] transition-colors whitespace-nowrap min-h-[38px] shadow-sm"
                      >
                        {t('btn_signed')}
                      </button>
                    ) : (
                      <button 
                        type="button"
                        onClick={() => onJoinJob(job.level, job.deposit)} 
                        className={cn(
                          "px-4 py-2 rounded-lg font-bold text-xs active:scale-[0.98] transition-colors text-white whitespace-nowrap min-h-[38px] shadow-sm",
                          job.level === JobLevel.INTERN 
                            ? "bg-amber-700 hover:bg-amber-800" 
                            : job.deposit > 0 
                              ? "bg-slate-950 hover:bg-slate-800" 
                              : "bg-blue-700 hover:bg-blue-800"
                        )}
                      >
                        {job.level === JobLevel.INTERN 
                          ? (currentLang === 'AM' ? 'የሙከራ ደረጃ ቀላቀል' : 'Join Intern') 
                          : t('btn_claim')}
                      </button>
                    )}
                  </div>
                </div>
                <div className={cn("rope-strip shrink-0", ropeColorClass)} aria-hidden="true" />
              </div>
            );
          })}
        </div>
      </div>
      
      <div className="pb-6" />
    </div>
  );
}

function ActiveInvestmentCountdown({ startDate, term }: { startDate: string; term: number }) {
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, expired: false, percentage: 0 });

  useEffect(() => {
    const calculateTime = () => {
      const startMs = startDate ? new Date(startDate).getTime() : Date.now();
      const endMs = startMs + term * 24 * 60 * 60 * 1000;
      const totalMs = term * 24 * 60 * 60 * 1000;
      const remainingMs = endMs - Date.now();

      if (remainingMs <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, expired: true, percentage: 100 });
        return;
      }

      const elapsedMs = totalMs - remainingMs;
      const percentage = Math.min(100, Math.max(0, (elapsedMs / totalMs) * 100));

      const days = Math.floor(remainingMs / (24 * 60 * 60 * 1000));
      const hours = Math.floor((remainingMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
      const minutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
      const seconds = Math.floor((remainingMs % (60 * 1000)) / 1000);

      setTimeLeft({ days, hours, minutes, seconds, expired: false, percentage });
    };

    calculateTime();
    const interval = setInterval(calculateTime, 1000);
    return () => clearInterval(interval);
  }, [startDate, term]);

  if (timeLeft.expired) {
    return (
      <div className="space-y-1.5 pt-2 border-t border-slate-50">
        <div className="flex justify-between items-center text-[9px] font-black uppercase tracking-wider text-emerald-600">
          <span className="flex items-center gap-1">
            <Clock size={12} />
            Investment Mature
          </span>
          <span className="font-mono">100% COMPLETE</span>
        </div>
        <div className="w-full h-1.5 bg-emerald-100 rounded-full overflow-hidden">
          <div className="h-full bg-emerald-500 rounded-full" style={{ width: '100%' }} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 pt-2 border-t border-slate-50">
      <div className="flex justify-between items-center text-[9px] font-black uppercase tracking-wider">
        <span className="flex items-center gap-1 text-slate-400">
          <Clock size={12} className="text-blue-500 animate-spin [animation-duration:8s]" />
          Remaining Time
        </span>
        <span className="font-mono text-blue-600">
          {timeLeft.days}d {String(timeLeft.hours).padStart(2, '0')}h {String(timeLeft.minutes).padStart(2, '0')}m {String(timeLeft.seconds).padStart(2, '0')}s
        </span>
      </div>
      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
        <div 
          className="h-full bg-gradient-to-r from-blue-500 to-indigo-600 rounded-full transition-all duration-1000" 
          style={{ width: `${timeLeft.percentage}%` }} 
        />
      </div>
    </div>
  );
}

function FundPage({ balance, investments = [], onInvest, handleAction, t }: { balance: { personal: number, income: number, workDeposit: number, recommended?: number, teamTasks?: number }, investments: any[], onInvest: (n: string, m: number, w: 'PERSONAL' | 'INCOME') => void, handleAction: (a: string) => void, t: any }) {
  const [activeSection, setActiveSection] = useState<'FUND' | 'ACTIVE' | 'RECORDS'>('FUND');
  const [activeSubTab, setActiveSubTab] = useState<'LIVE' | 'CLOSED'>('LIVE');
  const [showConfirmModal, setShowConfirmModal] = useState<any | null>(null);
  const [investAmount, setInvestAmount] = useState<string>('');
  const [selectedWallet, setSelectedWallet] = useState<'PERSONAL' | 'INCOME'>('PERSONAL');

  const selectedAmt = parseFloat(investAmount) || 0;
  const currentWalletBalance = selectedWallet === 'PERSONAL' ? balance.personal : (balance.income || 0);
  const isSufficient = showConfirmModal ? currentWalletBalance >= selectedAmt : false;
  const isMinMet = showConfirmModal ? selectedAmt >= showConfirmModal.minDeposit : false;
  const isMaxMet = showConfirmModal ? selectedAmt <= showConfirmModal.maxDeposit : false;
  const dailyIncome = showConfirmModal ? selectedAmt * (showConfirmModal.dailyProfit / 100) : 0;
  const cycleIncome = showConfirmModal ? dailyIncome * showConfirmModal.term : 0;
  const totalPayout = selectedAmt + cycleIncome;

  const activeInvestments = investments.filter(inv => inv.status !== 'closed');
  const totalActiveFundBalance = activeInvestments.reduce((acc, inv) => acc + (Number(inv.amount) || 0), 0);
  const allClosedRecords = investments.filter(inv => inv.status === 'closed');

  const handleOpenInvest = (inv: any) => {
    WebApp.HapticFeedback.impactOccurred('medium');
    setShowConfirmModal(inv);
    setInvestAmount(inv.minDeposit.toString());
    setSelectedWallet('PERSONAL');
  };

  const handleSelectSection = (tab: 'FUND' | 'ACTIVE' | 'RECORDS') => {
    WebApp.HapticFeedback.impactOccurred('light');
    setActiveSection(tab);
  };

  const handleConfirmInvestment = (e: any) => {
    e.preventDefault();
    const amount = parseFloat(investAmount);
    if (isNaN(amount) || amount < showConfirmModal.minDeposit) {
      WebApp.HapticFeedback.notificationOccurred('error');
      return;
    }
    if (amount > showConfirmModal.maxDeposit) {
      WebApp.HapticFeedback.notificationOccurred('error');
      return;
    }
    const currentBalanceVal = selectedWallet === 'PERSONAL' ? balance.personal : (balance.income || 0);
    if (currentBalanceVal < amount) {
      WebApp.HapticFeedback.notificationOccurred('error');
      return;
    }

    onInvest(showConfirmModal.name, amount, selectedWallet);
    setShowConfirmModal(null);
    setActiveSection('ACTIVE');
    setActiveSubTab('LIVE');
  };

  const renderClosedFundList = () => (
    allClosedRecords.length === 0 ? (
      <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-slate-500">{t('fund_no_records')}</p>
        <button
          type="button"
          onClick={() => handleAction(t('financial_record'))}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold whitespace-nowrap hover:bg-slate-800 active:scale-95 transition-all"
        >
          {t('financial_record')}
        </button>
      </div>
    ) : (
      <div className="space-y-3">
        {allClosedRecords.map((rec) => {
          const dailyReward = rec.amount * (rec.dailyProfit / 100);
          const totalProfit = dailyReward * rec.term;
          const maturityPayout = rec.amount + totalProfit;

          return (
            <div key={rec.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm relative overflow-hidden">
              <div className="absolute right-4 top-1/2 -translate-y-1/2 border-2 border-double border-red-500/80 text-red-600/85 font-bold text-xs px-3 py-1 rounded -rotate-[12deg] bg-white/95 select-none pointer-events-none z-10">
                Closed
              </div>

              <div className="space-y-2 opacity-75">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                  <span>ID {rec.id}</span>
                  <span>{rec.closedDate}</span>
                </div>
                <h4 className="text-base font-bold text-slate-900">{rec.name}</h4>

                <div className="grid grid-cols-2 gap-y-2.5 gap-x-3 border-t border-slate-100 pt-2.5 text-xs">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Invested Capital</span>
                    <span className="text-slate-800 font-bold tabular-nums">ETB {rec.amount.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Maturity Return</span>
                    <span className="text-emerald-700 font-bold tabular-nums">ETB {maturityPayout.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">Daily Interest</span>
                    <span className="text-slate-800 font-bold tabular-nums">+{rec.dailyProfit}%</span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">{t('investment_term')}</span>
                    <span className="text-slate-800 font-bold tabular-nums">{rec.term} {t('investment_term')}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => handleAction(t('financial_record'))}
          className="w-full min-h-[44px] py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition-colors"
        >
          {t('financial_record')}
        </button>
      </div>
    )
  );

  return (
    <div className="px-4 space-y-4 pt-4 pb-8 select-none">
      {/* Top Title */}
      <div className="pt-1">
        <h1 className="text-2xl font-black italic text-blue-600 tracking-tight whitespace-nowrap">
          {t('fund_title')}
        </h1>
      </div>

      {/* Total Balance in Fund Wallet */}
      <div className="bg-gradient-to-br from-blue-600 to-indigo-700 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10 space-y-1.5">
          <p className="text-blue-100 text-xs font-semibold tracking-wide">
            {t('fund_total_balance')}
          </p>
          <p className="text-3xl font-black tracking-tight tabular-nums leading-tight">
            ETB {totalActiveFundBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <div className="flex items-center gap-2 text-xs text-blue-100/90 font-medium pt-0.5">
            <span>{activeInvestments.length} {t('fund_tab_active')}</span>
            <span aria-hidden="true">·</span>
            <span>{allClosedRecords.length} {t('fund_tab_records')}</span>
          </div>
        </div>
        <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full translate-x-1/2 -translate-y-1/2 blur-2xl pointer-events-none" />
      </div>

      {/* Horizontal Section Bar: Fund | Active Fund | Financial Records */}
      <div
        role="tablist"
        aria-label={t('fund_title')}
        className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'FUND'}
          onClick={() => handleSelectSection('FUND')}
          className={cn(
            "flex-1 min-h-[44px] px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
            activeSection === 'FUND'
              ? "bg-white text-blue-700 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          {t('nav_fund')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'ACTIVE'}
          onClick={() => handleSelectSection('ACTIVE')}
          className={cn(
            "flex-1 min-h-[44px] px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
            activeSection === 'ACTIVE'
              ? "bg-white text-blue-700 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          <span>{t('fund_tab_active')}</span>
          {activeInvestments.length > 0 && (
            <span className="ml-1 tabular-nums opacity-75">({activeInvestments.length})</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'RECORDS'}
          onClick={() => handleSelectSection('RECORDS')}
          className={cn(
            "flex-[1.2] min-h-[44px] px-2 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
            activeSection === 'RECORDS'
              ? "bg-white text-blue-700 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          {t('fund_tab_records')}
        </button>
      </div>

      {/* Tab Content */}
      <div className="space-y-3 pt-1">
        {activeSection === 'FUND' && (
          <div className="space-y-3">
            {INVESTMENTS.map((inv) => (
              <div key={`fund-inv-${inv.id}`} className={cn("rounded-2xl p-5 text-white shadow-lg relative overflow-hidden", inv.color)}>
                <div className="relative z-10 flex justify-between items-start gap-4">
                  <div className="space-y-2.5">
                    <div>
                      <h3 className="text-xl font-black italic tracking-tight leading-tight">
                        {t('nav_fund')} {inv.id}
                      </h3>
                      <p className="text-xs text-blue-100/90 font-medium mt-0.5 tabular-nums">
                        {inv.term} {t('investment_term')} · ETB {inv.minDeposit.toLocaleString()} – {inv.maxDeposit.toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenInvest(inv)}
                      className="min-h-[44px] bg-white text-slate-900 px-6 py-2.5 rounded-xl font-bold text-xs whitespace-nowrap active:scale-95 transition-all shadow-sm hover:bg-slate-50"
                    >
                      {t('btn_invest')}
                    </button>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-2xl font-black italic text-emerald-400 tabular-nums leading-tight">+{inv.dailyProfit}%</p>
                    <p className="text-[11px] font-medium text-blue-100/90 mt-0.5">{t('investment_profit')}</p>
                  </div>
                </div>

                <div className="absolute top-1/2 right-0 w-24 h-32 bg-white/5 rounded-2xl -translate-y-1/2 translate-x-1/2 border border-white/10 pointer-events-none" />
              </div>
            ))}
          </div>
        )}

        {activeSection === 'ACTIVE' && (
          <div className="space-y-3">
            {/* Horizontal Sub-Tabs: Live Fund | Closed Fund */}
            <div
              role="tablist"
              aria-label={t('fund_tab_active')}
              className="flex items-center border-b border-slate-200"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'LIVE'}
                onClick={() => {
                  WebApp.HapticFeedback.impactOccurred('light');
                  setActiveSubTab('LIVE');
                }}
                className={cn(
                  "flex-1 min-h-[44px] px-3 py-2 text-xs font-bold whitespace-nowrap border-b-2 -mb-px transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                  activeSubTab === 'LIVE'
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                )}
              >
                <span>{t('fund_live_fund')}</span>
                {activeInvestments.length > 0 && (
                  <span className="ml-1 tabular-nums opacity-75">({activeInvestments.length})</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'CLOSED'}
                onClick={() => {
                  WebApp.HapticFeedback.impactOccurred('light');
                  setActiveSubTab('CLOSED');
                }}
                className={cn(
                  "flex-1 min-h-[44px] px-3 py-2 text-xs font-bold whitespace-nowrap border-b-2 -mb-px transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                  activeSubTab === 'CLOSED'
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                )}
              >
                <span>{t('fund_closed_fund')}</span>
                {allClosedRecords.length > 0 && (
                  <span className="ml-1 tabular-nums opacity-75">({allClosedRecords.length})</span>
                )}
              </button>
            </div>

            {activeSubTab === 'LIVE' ? (
              activeInvestments.length === 0 ? (
                <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-500">{t('fund_no_investments')}</p>
                  <button
                    type="button"
                    onClick={() => handleSelectSection('FUND')}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold whitespace-nowrap hover:bg-blue-700 active:scale-95 transition-all"
                  >
                    {t('btn_invest')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeInvestments.map((inv) => {
                    const expectedIncome = inv.amount * (inv.dailyProfit / 100) * inv.term;
                    return (
                      <div key={inv.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                        <div className="flex justify-between items-start gap-3">
                          <div className="min-w-0">
                            <p className="text-xs text-slate-500 font-medium tabular-nums">
                              ID {inv.id} · Active
                            </p>
                            <h4 className="text-base font-bold text-slate-900 tracking-tight mt-0.5 truncate">{inv.name}</h4>
                          </div>
                          <span className="text-xs font-bold text-emerald-700 tabular-nums whitespace-nowrap shrink-0">
                            +{inv.dailyProfit}% / day
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
                          <div>
                            <p className="text-[11px] font-medium text-slate-500">Invested</p>
                            <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">ETB {Number(inv.amount).toLocaleString()}</p>
                          </div>
                          <div>
                            <p className="text-[11px] font-medium text-slate-500">{t('investment_term')}</p>
                            <p className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{inv.term} {t('investment_term')}</p>
                          </div>
                          <div>
                            <p className="text-[11px] font-medium text-slate-500">Est. Return</p>
                            <p className="text-sm font-bold text-emerald-700 tabular-nums mt-0.5">+ETB {expectedIncome.toLocaleString()}</p>
                          </div>
                        </div>

                        <ActiveInvestmentCountdown startDate={inv.startDate} term={inv.term} />
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              renderClosedFundList()
            )}
          </div>
        )}

        {activeSection === 'RECORDS' && renderClosedFundList()}
      </div>
      <div className="pb-8" />

      {/* INVESTMENT CONFIRM & CUSTOM INPUT MODAL */}
      <AnimatePresence>
        {showConfirmModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs" onClick={() => setShowConfirmModal(null)}>
            <motion.div 
              initial={{ y: "100%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="w-full max-w-md bg-white rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl relative flex flex-col max-h-[92vh]"
              onClick={e => e.stopPropagation()}
            >
              <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-6 text-white relative flex-shrink-0 animate-fade-in">
                <div className="flex justify-between items-center">
                  <div>
                    <h3 className="text-xl font-black italic uppercase tracking-tighter">Setup Investment</h3>
                    <p className="text-[9px] font-black tracking-widest uppercase text-blue-200 mt-0.5">{showConfirmModal.name}</p>
                  </div>
                  <button onClick={() => setShowConfirmModal(null)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto flex-1 max-h-[52vh]">
                <div className="space-y-1.5 animate-fade-in">
                  <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-1">Select Funding Wallet</label>
                  <div className="grid grid-cols-2 gap-2.5">
                    {/* Personal Wallet Option */}
                    <button
                      type="button"
                      onClick={() => {
                        WebApp.HapticFeedback.impactOccurred('light');
                        setSelectedWallet('PERSONAL');
                      }}
                      className={cn(
                        "p-3 rounded-2xl border-2 text-left transition-all relative overflow-hidden flex flex-col justify-between h-[72px]",
                        selectedWallet === 'PERSONAL'
                          ? "bg-blue-500/5 border-blue-600 shadow-sm"
                          : "bg-white border-slate-100 opacity-70 hover:opacity-100 hover:border-slate-200"
                      )}
                    >
                      <span className="text-[8px] font-black uppercase tracking-widest text-slate-400">Personal</span>
                      <span className="text-sm font-black text-slate-800 leading-tight">ETB {balance.personal.toLocaleString()}</span>
                      {selectedWallet === 'PERSONAL' && (
                        <div className="absolute right-2.5 top-2.5 w-1.5 h-1.5 bg-blue-600 rounded-full" />
                      )}
                    </button>

                    {/* Income Wallet Option */}
                    <button
                      type="button"
                      onClick={() => {
                        WebApp.HapticFeedback.impactOccurred('light');
                        setSelectedWallet('INCOME');
                      }}
                      className={cn(
                        "p-3 rounded-2xl border-2 text-left transition-all relative overflow-hidden flex flex-col justify-between h-[72px]",
                        selectedWallet === 'INCOME'
                          ? "bg-emerald-500/5 border-emerald-500 shadow-sm"
                          : "bg-white border-slate-100 opacity-70 hover:opacity-100 hover:border-slate-200"
                      )}
                    >
                      <span className="text-[8px] font-black uppercase tracking-widest text-slate-400">Income</span>
                      <span className="text-sm font-black text-slate-800 leading-tight">ETB {(balance.income || 0).toLocaleString()}</span>
                      {selectedWallet === 'INCOME' && (
                        <div className="absolute right-2.5 top-2.5 w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Investment Amount (ETB)</label>
                  <div className="relative">
                    <input 
                      type="number"
                      value={investAmount}
                      onChange={(e) => setInvestAmount(e.target.value)}
                      placeholder={`${showConfirmModal.minDeposit} - ${showConfirmModal.maxDeposit}`}
                      className="w-full bg-white border-2 border-slate-100 rounded-2xl p-4 text-base font-black text-slate-900 focus:border-blue-600 focus:outline-none transition-colors"
                      min={showConfirmModal.minDeposit}
                      max={showConfirmModal.maxDeposit}
                      required
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">ETB</span>
                  </div>
                  <p className={cn(
                    "text-[9px] font-bold block uppercase ml-1",
                    (!isMinMet || !isMaxMet) && investAmount !== '' ? "text-rose-600" : "text-gray-400"
                  )}>
                    Min: ETB {showConfirmModal.minDeposit.toLocaleString()} · Max: ETB {showConfirmModal.maxDeposit.toLocaleString()}
                  </p>
                </div>

                <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100 space-y-2 text-[11px] font-bold text-slate-500">
                  <div className="flex justify-between">
                    <span className="uppercase text-[8px] font-black text-gray-400 tracking-wider">Daily Interest</span>
                    <span className="text-slate-800 font-extrabold">+{showConfirmModal.dailyProfit}% ({t('real_time')})</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="uppercase text-[8px] font-black text-gray-400 tracking-wider">{t('investment_term')}</span>
                    <span className="text-slate-800 font-extrabold">{showConfirmModal.term} {t('investment_term')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="uppercase text-[8px] font-black text-gray-400 tracking-wider">Est. Daily Income</span>
                    <span className="text-emerald-600 font-extrabold">ETB {dailyIncome.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="uppercase text-[8px] font-black text-gray-400 tracking-wider">Total Est. Profit</span>
                    <span className="text-emerald-600 font-extrabold">ETB {cycleIncome.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2 font-black text-xs">
                    <span className="uppercase text-[8.5px] font-black text-slate-600 tracking-wider">Payout on Maturity</span>
                    <span className="text-indigo-600">ETB {totalPayout.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-slate-100 bg-white flex gap-2.5 flex-shrink-0 pb-12 sm:pb-6">
                <button 
                  type="button" 
                  onClick={() => setShowConfirmModal(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-500 py-3.5 rounded-2xl font-black text-xs uppercase active:scale-[0.98] transition-all"
                >
                  Exit
                </button>
                <button 
                  type="button"
                  onClick={handleConfirmInvestment}
                  disabled={!isSufficient || !isMinMet || !isMaxMet}
                  className="flex-[2] bg-blue-600 hover:bg-blue-700 text-white py-3.5 rounded-2xl font-black text-xs uppercase shadow-lg shadow-blue-100 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {!isSufficient ? "Insufficient Balance" : !isMinMet ? "Check Minimum Amount" : !isMaxMet ? "Check Maximum Amount" : "Join & Invest"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function IncomePage({ t, currentLang }: { t: any, currentLang: Language }) {
  const table1Ref = useRef<HTMLDivElement>(null);
  const table2Ref = useRef<HTMLDivElement>(null);
  const table3Ref = useRef<HTMLDivElement>(null);
  const table4Ref = useRef<HTMLDivElement>(null);

  const [downloadingTable, setDownloadingTable] = useState<string | null>(null);

  const handleDownload = async (ref: React.RefObject<HTMLDivElement | null>, filename: string, tableName: string) => {
    if (!ref.current) return;
    setDownloadingTable(tableName);
    
    // Find scroll and table elements to calculate and allow full rendering
    const scrollContainer = ref.current.querySelector('.overflow-x-auto') as HTMLDivElement | null;
    const tableElement = ref.current.querySelector('table') as HTMLTableElement | null;
    
    const originalRefStyle = ref.current.getAttribute('style') || '';
    const originalScrollStyle = scrollContainer ? scrollContainer.getAttribute('style') || '' : '';
    
    try {
      const fullWidth = tableElement ? tableElement.scrollWidth + 40 : 800;
      const fullHeight = ref.current.scrollHeight + 40;

      if (scrollContainer) {
        scrollContainer.style.overflowX = 'visible';
        scrollContainer.style.width = 'auto';
        scrollContainer.style.maxWidth = 'none';
      }
      
      ref.current.style.width = `${fullWidth}px`;
      ref.current.style.maxWidth = 'none';
      ref.current.style.display = 'block';

      // Ensure element is visible and fully sized before capture
      const dataUrl = await toPng(ref.current, {
        backgroundColor: '#ffffff',
        width: fullWidth,
        height: fullHeight,
        style: {
          transform: 'scale(1)',
          borderRadius: '12px',
          padding: '20px',
          margin: '0',
          display: 'block',
        },
      });
      const link = document.createElement('a');
      link.download = filename;
      link.href = dataUrl;
      link.click();
      WebApp.HapticFeedback.notificationOccurred('success');
    } catch (err) {
      console.error('Failed to download table image', err);
      alert('Could not generate image. Please try again.');
    } finally {
      if (ref.current) {
        ref.current.setAttribute('style', originalRefStyle);
      }
      if (scrollContainer) {
        scrollContainer.setAttribute('style', originalScrollStyle);
      }
      setDownloadingTable(null);
    }
  };

  const renderJobDesc = (job: any) => {
    if (job.level === JobLevel.INTERN) {
      return t('income_intern_desc');
    }
    return t('income_job_desc')
      .replace('{deposit}', job.deposit.toLocaleString())
      .replace('{tasks}', job.dailyTasks.toString())
      .replace('{each}', job.eachOrder.toString())
      .replace('{daily}', (job.dailyTasks * job.eachOrder).toLocaleString())
      .replace('{monthly}', (job.dailyTasks * job.eachOrder * 30).toLocaleString())
      .replace('{yearly}', (job.dailyTasks * job.eachOrder * 360).toLocaleString())
      .replace('{level}', job.level);
  };

  return (
    <div className="pb-12 p-4 space-y-8 bg-transparent min-h-full">
      {/* Header */}
      <div className="text-center space-y-2 px-4">
        <h1 className="text-5xl font-black italic text-gray-900 tracking-tighter uppercase leading-none">{t('nav_income')}</h1>
        <p className="text-sm font-black text-blue-600 tracking-[0.2em] uppercase">{t('income_subtitle')}</p>
      </div>

      <div className="px-3 space-y-10">
        {/* Table of Level Income Rules */}
        <div className="space-y-4">
          <div className="bg-white/65 backdrop-blur-[2px] border border-blue-100 rounded-2xl py-3 px-6 flex flex-col sm:flex-row items-center justify-between gap-2 shadow-sm">
            <h2 className="text-base sm:text-lg font-black text-slate-800 uppercase tracking-tight">{t('income_title')}</h2>
            <button 
              onClick={() => handleDownload(table1Ref, 'earnova-level-income.png', 'LEVEL_INCOME')}
              disabled={downloadingTable !== null}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-all shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Download size={12} className={downloadingTable === 'LEVEL_INCOME' ? "animate-bounce" : ""} />
              {downloadingTable === 'LEVEL_INCOME' ? 'Saving...' : 'Save as Image'}
            </button>
          </div>
          
          <div ref={table1Ref} className="bg-white/75 backdrop-blur-[2px] p-2 rounded-xl">
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-center border-collapse min-w-max bg-white/70">
                <thead>
                  <tr className="bg-slate-600/90 text-white text-[9px] uppercase font-black tracking-widest whitespace-nowrap">
                    <th className="p-2 border border-slate-300">{t('profile_level')}</th>
                    <th className="p-2 border border-slate-300">{t('balance_work')}</th>
                    <th className="p-2 border border-slate-300">{t('daily_tasks')}</th>
                    <th className="p-2 border border-slate-300">{t('each_order')}</th>
                    <th className="p-2 border border-slate-300">{t('income_daily')}</th>
                    <th className="p-2 border border-slate-300">{t('income_30day')}</th>
                    <th className="p-2 border border-slate-300">{t('income_360day')}</th>
                  </tr>
                </thead>
                <tbody className="text-[10px] font-black text-slate-800 bg-transparent">
                  {JOBS.map((job) => {
                    const daily = job.dailyTasks * job.eachOrder;
                    return (
                      <tr key={`income-job-row-${job.id}`} className="even:bg-slate-50 whitespace-nowrap">
                        <td className="p-2 border border-slate-200 uppercase">{job.level === JobLevel.INTERN ? t('job_intern') : job.level}</td>
                        <td className="p-2 border border-slate-200">{job.deposit.toLocaleString()}</td>
                        <td className="p-2 border border-slate-200">{job.dailyTasks}</td>
                        <td className="p-2 border border-slate-200">{job.eachOrder}</td>
                        <td className="p-2 border border-slate-200 font-bold text-slate-900">{daily.toLocaleString()}</td>
                        <td className="p-2 border border-slate-200">{job.level === JobLevel.INTERN ? '-' : (daily * 30).toLocaleString()}</td>
                        <td className="p-2 border border-slate-200">{job.level === JobLevel.INTERN ? '-' : (daily * 360).toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Detailed Level Descriptions */}
        <div className="space-y-4">
          {JOBS.map((job) => (
            <div key={`income-job-desc-${job.id}`} className="p-4 rounded-2xl border border-white/80 bg-white/65 backdrop-blur-[2px] space-y-3 shadow-sm">
              <h3 className="text-lg font-black text-blue-600 uppercase text-center italic">{job.level === JobLevel.INTERN ? t('job_intern') : job.level}</h3>
              <p className="text-[11px] font-bold text-slate-700 leading-relaxed text-center px-4">
                {renderJobDesc(job)}
              </p>
            </div>
          ))}
        </div>

        {/* Upgrade Level Rules */}
        <div className="space-y-4">
          <div className="bg-white/65 backdrop-blur-[2px] border border-blue-100 rounded-2xl py-3 px-6 flex flex-col sm:flex-row items-center justify-between gap-2 shadow-sm">
            <h2 className="text-base sm:text-lg font-black text-slate-800 uppercase tracking-tight">{t('income_up_rules')}</h2>
            <button 
              onClick={() => handleDownload(table2Ref, 'earnova-upgrade-rules.png', 'UPGRADE_RULES')}
              disabled={downloadingTable !== null}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-all shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Download size={12} className={downloadingTable === 'UPGRADE_RULES' ? "animate-bounce" : ""} />
              {downloadingTable === 'UPGRADE_RULES' ? 'Saving...' : 'Save as Image'}
            </button>
          </div>
          
          <div ref={table2Ref} className="bg-white/75 backdrop-blur-[2px] p-2 rounded-xl">
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-center border-collapse bg-white/70">
                <thead>
                  <tr className="bg-slate-600/90 text-white text-[9px] uppercase font-black tracking-widest">
                    <th className="p-2 border border-slate-300">{t('income_up_level')}</th>
                    <th className="p-2 border border-slate-300">Bonus %</th>
                    <th className="p-2 border border-slate-300">Referral Bonus (ETB)</th>
                  </tr>
                </thead>
                <tbody className="text-[10px] font-black text-slate-800 bg-transparent">
                  {UP_LEVEL_RULES.map((rule) => (
                    <tr key={`up-level-rule-${rule.level}`} className="even:bg-slate-50 whitespace-nowrap">
                      <td className="p-2 border border-slate-200">{rule.level}</td>
                      <td className="p-2 border border-slate-200">{rule.ratio}</td>
                      <td className="p-2 border border-slate-200">{rule.level1.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Direct Referral Bonus Explanation */}
        <div className="p-4 rounded-2xl border border-white/80 bg-white/65 backdrop-blur-[2px] space-y-2 shadow-sm text-center">
          <p className="text-[11px] font-bold text-slate-700 leading-relaxed">
            Earn a 12% direct referral bonus when someone you directly invited joins or upgrades a job level.
          </p>
        </div>

        {/* Table of Position Rules */}
        <div className="space-y-4">
          <div className="bg-white/65 backdrop-blur-[2px] border border-blue-100 rounded-2xl py-3 px-6 flex flex-col sm:flex-row items-center justify-between gap-2 shadow-sm">
            <h2 className="text-base sm:text-lg font-black text-slate-800 uppercase tracking-tight">{t('income_pos_rules')}</h2>
            <button 
              onClick={() => handleDownload(table4Ref, 'earnova-position-rules.png', 'POSITION_RULES')}
              disabled={downloadingTable !== null}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-all shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Download size={12} className={downloadingTable === 'POSITION_RULES' ? "animate-bounce" : ""} />
              {downloadingTable === 'POSITION_RULES' ? 'Saving...' : 'Save as Image'}
            </button>
          </div>
          
          <div ref={table4Ref} className="bg-white/75 backdrop-blur-[2px] p-2 rounded-xl">
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-center border-collapse min-w-max bg-white/70">
                <thead>
                  <tr className="bg-slate-600/90 text-white text-[9px] uppercase font-black tracking-widest whitespace-nowrap">
                    <th className="p-2 border border-slate-300 text-left">{t('income_pos_title')}</th>
                    <th className="p-2 border border-slate-300">{t('income_team_size')}</th>
                    <th className="p-2 border border-slate-300">{t('income_monthly_salary')}</th>
                  </tr>
                </thead>
                <tbody className="text-[10px] font-black text-slate-800 whitespace-nowrap bg-transparent">
                  {POSITION_RULES.map((rule) => {
                    const posKey = rule.position === 'Internship Assistant' ? 'pos_intern_assistant' :
                                 rule.position === 'Official Assistant' ? 'pos_official_assistant' :
                                 rule.position === 'Formal Supervisor' ? 'pos_formal_supervisor' :
                                 rule.position === 'Marketing Manager' ? 'pos_marketing_manager' :
                                 rule.position === 'Regional Manager' ? 'pos_regional_manager' :
                                 rule.position === 'Marketing Director' ? 'pos_marketing_director' :
                                 rule.position === 'Company Partner' ? 'pos_company_partner' : null;

                    const sizeKey = rule.teamSize === '15 regular users' ? 'team_15_direct' :
                                  rule.teamSize === '25 regular users' ? 'team_25_direct' :
                                  rule.teamSize === '75 regular users' ? 'team_150_team' :
                                  rule.teamSize === '150 regular users' ? 'team_500_team' :
                                  rule.teamSize === '250 regular users' ? 'team_1500_team' :
                                  rule.teamSize === '500 regular users' ? 'team_3500_team' :
                                  rule.teamSize === '1000 regular users' ? 'team_7000_team' : null;

                    return (
                      <tr key={`pos-rule-row-${rule.position}`} className="even:bg-slate-50">
                        <td className="p-2 border border-slate-200 text-left">{posKey ? t(posKey as any) : rule.position}</td>
                        <td className="p-2 border border-slate-200">{sizeKey ? t(sizeKey as any) : rule.teamSize}</td>
                        <td className="p-2 border border-slate-200 font-black text-slate-900">{rule.monthlySalary.toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Position Descriptions */}
        <div className="space-y-4">
          {POSITION_RULES.map((rule) => {
            const posKey = rule.position === 'Internship Assistant' ? 'pos_intern_assistant' :
                         rule.position === 'Official Assistant' ? 'pos_official_assistant' :
                         rule.position === 'Formal Supervisor' ? 'pos_formal_supervisor' :
                         rule.position === 'Marketing Manager' ? 'pos_marketing_manager' :
                         rule.position === 'Regional Manager' ? 'pos_regional_desc' :
                         rule.position === 'Marketing Director' ? 'pos_marketing_director' :
                         rule.position === 'Company Partner' ? 'pos_company_partner' : null;
            const posName = posKey ? t(posKey as any) : rule.position;

            let desc = "";
            if (rule.position === 'Formal Supervisor') desc = t('income_pos_supervisor_desc');
            else if (rule.position === 'Marketing Manager') desc = t('income_pos_manager_desc');
            else if (rule.position === 'Regional Manager') desc = t('income_pos_regional_desc');
            else if (rule.position === 'Marketing Director') desc = t('income_pos_director_desc');
            else if (rule.position === 'Company Partner') desc = t('income_pos_partner_desc');
            else desc = t('income_pos_simple_desc').replace('{count}', rule.teamSize.split(' ')[0]);

            return (
              <div key={`pos-desc-card-${rule.position}`} className="p-4 rounded-2xl border border-white/80 bg-white/65 backdrop-blur-[2px] space-y-3 shadow-sm text-center">
                <h3 className="text-lg font-black text-blue-600 uppercase italic">{posName}</h3>
                <p className="text-[11px] font-bold text-slate-700 italic">
                  {posName}, {desc}, {t('income_monthly_salary').toLowerCase()} {t('balance_work')} {rule.monthlySalary.toLocaleString()} ETB
                </p>
              </div>
            );
          })}
          <div className="p-4 rounded-2xl border border-white/80 bg-white/65 backdrop-blur-[2px] shadow-sm text-center">
            <p className="text-[11px] font-bold text-slate-700 leading-relaxed">
              {t('income_career_desc')}
            </p>
          </div>
        </div>

        {/* Fund Rules Explanation */}
        <div className="space-y-4">
          <div className="bg-white/65 backdrop-blur-[2px] border border-blue-100 rounded-2xl py-2 px-6 text-center shadow-sm">
            <h2 className="text-lg font-black text-slate-800 uppercase tracking-tight">{t('income_fund_rules_title')}</h2>
          </div>

          <div className="p-4 rounded-2xl border border-white/80 bg-white/65 backdrop-blur-[2px] shadow-sm text-center">
            <p className="text-[11px] font-bold text-slate-700 leading-relaxed">
              {t('income_fund_desc')}
            </p>
          </div>
          
          <div className="p-4 rounded-2xl border border-white/80 bg-white/65 backdrop-blur-[2px] shadow-sm flex items-center gap-4">
            <div className="w-20 h-20 bg-blue-50 rounded-2xl flex items-center justify-center border border-blue-100 shadow-inner shrink-0">
              <span className="text-3xl font-black text-blue-600">F1</span>
            </div>
            <div className="space-y-3 flex-1 min-w-0">
              <h3 className="text-xl font-black text-slate-800 tracking-tight">{t('nav_fund')} 1</h3>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="overflow-hidden">
                  <p className="text-[8px] font-bold text-slate-400 uppercase">{t('income_fund_cycle')}</p>
                  <p className="text-[10px] font-black text-slate-800">7{t('income_daily').replace(/[\s\S]*/, currentLang === 'EN' ? 'Day' : currentLang === 'AM' ? 'ቀን' : currentLang === 'OR' ? 'Guyyaa' : 'Maalmood')}</p>
                </div>
                <div className="overflow-hidden">
                  <p className="text-[8px] font-bold text-slate-400 uppercase">{t('investment_profit')}</p>
                  <p className="text-[10px] font-black text-slate-800">1.5%</p>
                </div>
                <div className="overflow-hidden">
                  <p className="text-[8px] font-bold text-slate-400 uppercase whitespace-nowrap">{t('investment_min').substring(0, 8)}...</p>
                  <p className="text-[10px] font-black text-slate-800">1000</p>
                </div>
              </div>
            </div>
          </div>

          {[
            t('income_exclusive_benefits'),
            t('income_purchase_instructions'),
            t('income_fund_reminder'),
            t('income_return_example'),
          ].map((text, idx) => (
            <div key={`fund-info-note-${idx}`} className="p-4 rounded-2xl border border-white/80 bg-white/65 backdrop-blur-[2px] shadow-sm text-center">
              <p className="text-[11px] font-bold text-slate-700 leading-relaxed whitespace-pre-wrap">{text}</p>
            </div>
          ))}
        </div>

        {/* Closing Welcome */}
        <div className="space-y-6 pt-4">
          <div className="p-6 rounded-3xl border border-white/80 bg-white/65 backdrop-blur-[2px] shadow-lg space-y-4 text-center">
            <p className="text-lg font-black text-blue-600 leading-relaxed italic">
              {t('income_closing_welcome')}
            </p>
          </div>
          
          <div className="relative rounded-2xl overflow-hidden h-40 shadow-md border border-slate-200/80 bg-gradient-to-br from-[#0f1f3d] via-[#1b3158] to-[#0b1326] flex items-center justify-between px-5 gap-3">
            <div className="relative z-10 max-w-[50%] space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                Sunshine's Library
              </p>
              <h4 className="text-base sm:text-lg font-serif font-bold text-white leading-tight">
                Real Books, Daily Rewards
              </h4>
              <p className="text-[10px] text-slate-200/85 leading-snug">
                Rate curated book covers every day across all Job levels.
              </p>
            </div>
            <div className="relative z-10 flex items-end justify-end shrink-0 w-[48%] h-[132px]">
              <div className="w-[54px] -rotate-12 -mr-4 mb-1 opacity-95 shadow-xl">
                <BookCoverArt book={buildGeneratedBook(4, 22)} size="grid" className="rounded-md border border-white/15" />
              </div>
              <div className="w-[66px] z-20 shadow-2xl -mb-1">
                <BookCoverArt book={buildGeneratedBook(9, 22)} size="featured" className="rounded-md border border-white/25" />
              </div>
              <div className="w-[54px] rotate-12 -ml-4 mb-1 opacity-95 shadow-xl">
                <BookCoverArt book={buildGeneratedBook(14, 22)} size="grid" className="rounded-md border border-white/15" />
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="pb-16" />
    </div>
  );
}

const DEFAULT_FALLBACK_VIDEO_TASKS = [
  {
    id: 'earnova-def-ad-01',
    title: "Sunshine's Library Smart Investment Portfolio Allocation Strategy",
    url: 'https://www.youtube.com/watch?v=gT_PccP-Fq0',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  },
  {
    id: 'earnova-def-ad-02',
    title: 'Understanding Compound Interest and Daily Accumulation',
    url: 'https://www.youtube.com/watch?v=pyG4f7627vU',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  },
  {
    id: 'earnova-def-ad-03',
    title: 'Asset Allocation and Passive Income Guide',
    url: 'https://www.youtube.com/watch?v=SfPH7X7Vv1s',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  },
  {
    id: 'earnova-def-ad-04',
    title: 'Global Financial Management & Mutual Funds Tutorial',
    url: 'https://www.youtube.com/watch?v=zR6zN6e4z_k',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  },
  {
    id: 'earnova-def-ad-05',
    title: 'Building Long Term Wealth via High-Yield Streams',
    url: 'https://www.youtube.com/watch?v=Vz_91gM9eMo',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  },
  {
    id: 'earnova-def-ad-06',
    title: 'Effective Money Saving and Smart Budgeting Mechanics',
    url: 'https://www.youtube.com/watch?v=pAnJitE72g4',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  },
  {
    id: 'earnova-def-ad-07',
    title: 'Introduction to Blockchain & Decentralized Smart Ledgers',
    url: 'https://www.youtube.com/watch?v=yubzJw0uiE4',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  },
  {
    id: 'earnova-def-ad-08',
    title: 'The Blueprint for Personal Finance and Retirement Planning',
    url: 'https://www.youtube.com/watch?v=9vjN2gNsc6U',
    category: 'BOOK RATING',
    commission: 5.0,
    dbSource: true
  }
];

// Memory caches to eliminate repetitive Firestore reads during Mini-App navigation and tab switches
let globalTasksCache: any[] | null = null;
let globalTasksLastFetchedAt = 0;
const globalCompletedTaskIdsCache: Record<string, string[]> = {};
const globalCompletedLastFetchedAt: Record<string, number> = {};

function TaskPage({ currentLevel, onTaskAction, tasksClaimedToday, currentUser, t, currentLang = 'EN', onShowHistory, createdAt }: { currentLevel: JobLevel, onTaskAction: (t: string, c: number, taskId?: string) => Promise<boolean>, tasksClaimedToday: number, currentUser: any, t: any, currentLang?: string, onShowHistory: () => void, createdAt?: string }) {
  const isInternUser = currentLevel === JobLevel.INTERN || String(currentLevel).toUpperCase() === 'INTERN';
  const isTrialExpired = isInternUser && createdAt && (Date.now() > new Date(createdAt).getTime() + 2 * 24 * 60 * 60 * 1000);

  const job = JOBS.find(j => j.level === currentLevel) || JOBS[0];
  const taskCount = job.dailyTasks;
  const commission = job.eachOrder;
  const [timeLeft, setTimeLeft] = useState('');
  const [dbCompletedIds, setDbCompletedIds] = useState<string[]>([]);
  
  // Realtime Firestore tasks list
  const [dbTasks, setDbTasks] = useState<any[]>([]);
  
  // Assigned tasks for today state
  const [assignedMissions, setAssignedMissions] = useState<any[]>([]);
  const [isAllocating, setIsAllocating] = useState(false);
  const [allocationProgress, setAllocationProgress] = useState(0);
  const [allocationStep, setAllocationStep] = useState('');

  // Featured Big-Screen Player & Rating state
  const [featuredTaskId, setFeaturedTaskId] = useState<string | null>(null);
  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [showCongrats, setShowCongrats] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [visibleCatalogCount, setVisibleCatalogCount] = useState<number>(18);
  const [customOrderIds, setCustomOrderIds] = useState<string[]>([]);
  const [extraRealBooks, setExtraRealBooks] = useState<BookCatalogItem[]>([]);
  const [loadingMoreBooks, setLoadingMoreBooks] = useState<boolean>(false);
  const olPageRef = useRef<number>(0);
  const isFetchingMoreRef = useRef<boolean>(false);
  const playerSectionRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Claimed task states (local memory)
  const getTodayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };

  const userId = getUserDocId();
  const assignStatusKey = `earnova_assigned_status_${userId}_${getTodayKey()}`;
  const assignContentKey = `earnova_assigned_content_${userId}_${getTodayKey()}`;
  const localClaimedKey = `earnova_claimed_tasks_${userId}_${getTodayKey()}`;

  const [claimedList, setClaimedList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(localClaimedKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn("Invalid claimedList JSON ignored:", e);
    }
    return [];
  });

  // Build unlimited scrollable book cover catalog (DB tasks + infinite unique generated books)
  const baseDbBookPool = React.useMemo<BookCatalogItem[]>(() => {
    const seen = new Set<string>();
    const pool: BookCatalogItem[] = [];
    const pushUnique = (item: any) => {
      if (!item || typeof item !== 'object') return;
      const key = String(item.title || item.id);
      if (seen.has(key)) return;
      // Skip legacy default video task titles so users immediately see real book covers
      if (item.id && String(item.id).startsWith('earnova-def-ad-')) return;
      seen.add(key);
      pool.push(normalizeDbTaskToBook(item, pool.length, commission));
    };

    assignedMissions.forEach(pushUnique);
    dbTasks.forEach(pushUnique);
    return pool;
  }, [assignedMissions, dbTasks, commission]);

  const catalogItems = React.useMemo<BookCatalogItem[]>(() => {
    const totalNeeded = Math.max(visibleCatalogCount, 18);
    const items: BookCatalogItem[] = [...baseDbBookPool];
    const seenIds = new Set(items.map(it => it.id));
    const seenTitles = new Set(items.map(it => it.title.trim().toLowerCase()));

    // First fill with the 60 curated real books with exact verified Open Library covers
    let seedIdx = 0;
    while (items.length < totalNeeded && seedIdx < 60) {
      const book = buildGeneratedBook(seedIdx++, commission);
      if (!seenIds.has(book.id) && !seenTitles.has(book.title.trim().toLowerCase())) {
        seenIds.add(book.id);
        seenTitles.add(book.title.trim().toLowerCase());
        items.push(book);
      }
    }

    // Then append dynamically fetched real Open Library books with exact covers
    for (const realBook of extraRealBooks) {
      if (items.length >= totalNeeded) break;
      const tKey = realBook.title.trim().toLowerCase();
      if (!seenIds.has(realBook.id) && !seenTitles.has(tKey)) {
        seenIds.add(realBook.id);
        seenTitles.add(tKey);
        items.push({ ...realBook, commission });
      }
    }

    // Offline fallback: cycle curated real books with their exact covers if network didn't supply more yet
    while (items.length < totalNeeded) {
      items.push(buildGeneratedBook(seedIdx++, commission));
    }

    if (customOrderIds.length === 0) return items;
    const itemMap = new Map(items.map(it => [it.id, it]));
    const ordered: BookCatalogItem[] = [];
    customOrderIds.forEach(id => {
      const found = itemMap.get(id);
      if (found) {
        ordered.push(found);
        itemMap.delete(id);
      }
    });
    itemMap.forEach(val => ordered.push(val));
    return ordered;
  }, [baseDbBookPool, extraRealBooks, visibleCatalogCount, customOrderIds, commission]);

  // Infinite scroll sentinel to load unlimited real book covers vertically
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(e => e.isIntersecting)) {
          setVisibleCatalogCount(prev => prev + 9);
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [catalogItems.length]);

  // Fetch additional real books with exact Open Library covers when scrolling near the end of loaded books
  useEffect(() => {
    const knownCount = baseDbBookPool.length + 60 + extraRealBooks.length;
    if (visibleCatalogCount + 12 >= knownCount && !isFetchingMoreRef.current) {
      isFetchingMoreRef.current = true;
      setLoadingMoreBooks(true);
      const pageToFetch = olPageRef.current++;
      fetchRealBooksPage(pageToFetch, commission)
        .then((more) => {
          if (more.length > 0) {
            setExtraRealBooks(prev => {
              const existing = new Set(prev.map(b => b.id));
              const filtered = more.filter(b => !existing.has(b.id));
              return filtered.length > 0 ? [...prev, ...filtered] : prev;
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          isFetchingMoreRef.current = false;
          setLoadingMoreBooks(false);
        });
    }
  }, [visibleCatalogCount, baseDbBookPool.length, extraRealBooks.length, commission]);

  // Sync featured task when catalog loads
  useEffect(() => {
    if (catalogItems.length === 0) {
      setFeaturedTaskId(null);
      return;
    }
    setFeaturedTaskId((prev) => {
      if (prev && catalogItems.some(m => m.id === prev)) return prev;
      const firstUnclaimed = catalogItems.find(m => !claimedList.includes(m.id));
      return (firstUnclaimed || catalogItems[0]).id;
    });
  }, [catalogItems, claimedList]);

  const handleSelectGridTask = (clickedId: string) => {
    if (!clickedId || clickedId === featuredTaskId) {
      playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    // Swap clicked task position with the current featured task inside the visible catalog order
    const ids = catalogItems.map(m => m.id);
    const currentIdx = featuredTaskId ? ids.indexOf(featuredTaskId) : 0;
    const clickedIdx = ids.indexOf(clickedId);
    if (currentIdx !== -1 && clickedIdx !== -1 && currentIdx !== clickedIdx) {
      const temp = ids[currentIdx];
      ids[currentIdx] = ids[clickedIdx];
      ids[clickedIdx] = temp;
      setCustomOrderIds(ids);
    }

    setFeaturedTaskId(clickedId);
    setSelectedRating(0);
    setHoverRating(0);
    setSelectedTag('');
    setClaimError(null);

    try {
      WebApp.HapticFeedback.selectionChanged();
    } catch {}

    setTimeout(() => {
      playerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  // Load database tasks from Firestore tasks collection (real-time snapshot listener)
  useEffect(() => {
    const q = query(collection(db, 'tasks'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const tasks = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
      globalTasksCache = tasks;
      globalTasksLastFetchedAt = Date.now();
      setDbTasks(tasks);
    }, (err) => {
      console.warn("Realtime tasks snapshot listener failed (using cache):", err);
      if (globalTasksCache) {
        setDbTasks(globalTasksCache);
      }
    });

    return () => unsubscribe();
  }, []);

  // Sync historical claims from user profile in Firestore (real-time snapshot listener)
  useEffect(() => {
    const activeUserId = getUserDocId();
    if (!activeUserId) return;

    const userRef = doc(db, 'users', activeUserId);
    const unsubscribe = onSnapshot(userRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (data && data.completedTaskIds && Array.isArray(data.completedTaskIds)) {
          setDbCompletedIds(data.completedTaskIds);
          globalCompletedTaskIdsCache[activeUserId] = data.completedTaskIds;
          globalCompletedLastFetchedAt[activeUserId] = Date.now();
          localStorage.setItem(`earnova_historical_claimed_${activeUserId}`, JSON.stringify(data.completedTaskIds));
        }
      }
    }, (err) => {
      console.warn("Realtime claims snapshot listener failed (using cache):", err);
      try {
        const savedClaims = localStorage.getItem(`earnova_historical_claimed_${activeUserId}`);
        if (savedClaims) {
          const parsed = JSON.parse(savedClaims);
          if (Array.isArray(parsed)) {
            setDbCompletedIds(parsed);
          }
        }
      } catch (e) {}
    });

    return () => unsubscribe();
  }, []);

  // Load today's completed task IDs from taskHistory to ensure accurate real-time local sync representing today only
  useEffect(() => {
    const activeUserId = getUserDocId();
    if (!activeUserId || assignedMissions.length === 0) return;

    let unsubscribe = () => {};
    try {
      const q = query(
        collection(db, 'taskHistory'),
        where('userId', '==', activeUserId)
      );

      unsubscribe = onSnapshot(q, (snapshot) => {
        const todayStr = new Date().toDateString();
        const claimedToday: string[] = [];
        
        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.timestamp) {
            const dateObj = data.timestamp.toDate ? data.timestamp.toDate() : new Date(data.timestamp);
            if (dateObj.toDateString() === todayStr) {
              const tId = data.taskId;
              if (tId) {
                claimedToday.push(tId);
              }
            }
          }
        });

        // Map completed task IDs to specific assigned mission IDs precisely to avoid false-claiming duplicates
        const baseTaskCountMap: Record<string, number> = {};
        claimedToday.forEach(tId => {
          baseTaskCountMap[tId] = (baseTaskCountMap[tId] || 0) + 1;
        });

        const matchedSlots = new Set<string>();
        
        // Step 1: Match exact slot IDs first
        assignedMissions.forEach(mission => {
          if (claimedToday.includes(mission.id)) {
            matchedSlots.add(mission.id);
            if (baseTaskCountMap[mission.id] > 0) {
              baseTaskCountMap[mission.id]--;
            }
            if (mission.baseTaskId && baseTaskCountMap[mission.baseTaskId] > 0) {
              baseTaskCountMap[mission.baseTaskId]--;
            }
          }
        });

        // Step 2: Fallback to match slot by baseTaskId for older claims or non-slot schemas
        // up to the remaining count to keep 1-to-1 sync.
        assignedMissions.forEach(mission => {
          if (!matchedSlots.has(mission.id)) {
            const baseId = mission.baseTaskId || mission.id;
            if (baseId && baseTaskCountMap[baseId] > 0) {
              matchedSlots.add(mission.id);
              baseTaskCountMap[baseId]--;
            }
          }
        });

        const matchedMissionIds = Array.from(matchedSlots);

        if (matchedMissionIds.length > 0) {
          setClaimedList(prev => {
            const next = Array.from(new Set([...prev, ...matchedMissionIds]));
            if (JSON.stringify(next) !== JSON.stringify(prev)) {
              localStorage.setItem(localClaimedKey, JSON.stringify(next));
              return next;
            }
            return prev;
          });
        } else {
          // If Firestore has 0 completed today, synchronise it with empty local claimedList if tasksClaimedToday is 0
          if (tasksClaimedToday === 0) {
            setClaimedList(prev => {
              if (prev.length > 0) {
                localStorage.setItem(localClaimedKey, JSON.stringify([]));
                return [];
              }
              return prev;
            });
          }
        }
      }, (err) => {
        console.warn("Realtime taskHistory sync listener failed:", err);
      });
    } catch (e) {
      console.error("Failed to setup realtime taskHistory selector:", e);
    }

    return () => unsubscribe();
  }, [assignedMissions, tasksClaimedToday]);

  // Fetch or set existing allocated tasks from localStorage and clear old fallbacks if present
  useEffect(() => {
    const savedContent = localStorage.getItem(assignContentKey);
    if (savedContent) {
      try {
        const parsed = JSON.parse(savedContent);
        if (Array.isArray(parsed)) {
          const hasFallbacks = parsed.some((t: any) => 
            t && (
              !t.dbSource || 
              (t.id && String(t.id).includes('fallback')) || 
              (t.title && (
                t.title.includes('Review E-Wallet Tech') || 
                t.title.includes('Watch Commercial Spot') || 
                t.title.includes('Verify User Flow') || 
                t.title.includes('Evaluate Video Spot') || 
                t.title.includes('Review Video Content') || 
                t.title.includes('Watch Ad Promotion') || 
                t.title.includes('Rate Media Commercial')
              ))
            )
          );
          if (hasFallbacks || parsed.length !== taskCount) {
            localStorage.removeItem(assignContentKey);
            localStorage.removeItem(assignStatusKey);
            setAssignedMissions([]);
          } else {
            setAssignedMissions(parsed);
          }
        } else {
          localStorage.removeItem(assignContentKey);
          localStorage.removeItem(assignStatusKey);
          setAssignedMissions([]);
        }
      } catch (e) {
        setAssignedMissions([]);
      }
    }
  }, [assignContentKey, assignStatusKey, taskCount]);

  // Sync timers
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      const tomorrow = new Date();
      tomorrow.setHours(24, 0, 0, 0);
      const diff = tomorrow.getTime() - now.getTime();
      
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      
      setTimeLeft(`${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Normalize comparison to match task levels securely (e.g. LEVEL 1 -> JOB1, INTERN -> INTERN)
  const normalizeLevel = (lvlStr: string) => {
    if (!lvlStr) return 'ALL';
    const clean = lvlStr.trim().toUpperCase();
    if (clean === 'ALL') return 'ALL';
    if (clean === 'INTERN' || clean === 'INTERNSHIP' || clean === 'INTERN USERS') return 'INTERN';
    
    // Convert "LEVEL 1" or "LEVEL1" -> "JOB1"
    const lvlMatch = clean.match(/LEVEL\s*(\d+)/);
    if (lvlMatch) {
      return `JOB${lvlMatch[1]}`;
    }
    // Convert "JOB 1" -> "JOB1"
    const jobMatch = clean.match(/JOB\s*(\d+)/);
    if (jobMatch) {
      return `JOB${jobMatch[1]}`;
    }
    return clean;
  };

  const isLocked = tasksClaimedToday >= taskCount;

  // Let's create an allocator handler
  const handleAllocateTasks = () => {
    let matchedDbTasks = dbTasks.filter(item => {
      const lv = item.level ? item.level.toUpperCase() : 'ALL';
      // If user is on INTERN level, make ALL uploaded tasks available to them!
      if (normalizeLevel(currentLevel) === 'INTERN') {
        return true;
      }
      return normalizeLevel(lv) === 'ALL' || normalizeLevel(lv) === normalizeLevel(currentLevel);
    });

    // Fallback: if no tasks are matched for our level but there are ANY tasks uploaded, use them to prevent blockages!
    if (matchedDbTasks.length === 0 && dbTasks.length > 0) {
      matchedDbTasks = dbTasks;
    }

    // Ultimate fallback: if absolutely no tasks are present in the system, load premium pre-allocated tasks so users are never blocked
    if (matchedDbTasks.length === 0) {
      matchedDbTasks = DEFAULT_FALLBACK_VIDEO_TASKS;
    }

    setIsAllocating(true);
    setAllocationProgress(0);
    setAllocationStep('Connecting to secure streaming gateways...');
    WebApp.HapticFeedback.impactOccurred('medium');

    const steps = [
      { progress: 15, text: 'Resolving active sponsors with level credentials...' },
      { progress: 40, text: 'Synchronizing ad buffers and stream packages...' },
      { progress: 70, text: `Synthesizing daily payload matches for Job Level ${currentLevel}...` },
      { progress: 95, text: 'Confirming high-commission stream validation...' },
      { progress: 100, text: 'Allocation Sequence Complete!' }
    ];

    let currentStepIdx = 0;
    const interval = setInterval(() => {
      if (currentStepIdx < steps.length) {
        const stepStatus = steps[currentStepIdx];
        setAllocationProgress(stepStatus.progress);
        setAllocationStep(stepStatus.text);
        currentStepIdx++;
        WebApp.HapticFeedback.impactOccurred('light');
      } else {
        clearInterval(interval);
        
        // Suppositions & Generative Fallbacks
        const results: any[] = [];
        
        // 1. Unseen matching tasks first (prioritizing new content)
        // Combine real-time dbCompletedIds with localStorage historical fallback
        const localHistKey = `earnova_historical_claimed_${userId}`;
        let localHist: string[] = [];
        if (localHistKey) {
          try {
            const savedStr = localStorage.getItem(localHistKey);
            if (savedStr) localHist = JSON.parse(savedStr);
          } catch {}
        }
        const allCompletedIds = Array.from(new Set([...dbCompletedIds, ...localHist]));

        const unseen = matchedDbTasks.filter(t => !allCompletedIds.includes(t.id));
        unseen.forEach((t) => {
          if (results.length < taskCount) {
            results.push({
              id: t.id || Math.random().toString(),
              baseTaskId: t.id,
              title: t.title,
              url: t.url,
              commission: t.commission || commission,
              category: t.category || 'BOOK RATING',
              dbSource: true
            });
          }
        });

        // 2. If we need more to meet the daily taskCount quota, cyclically pull from all available level tasks starting from the oldest (index 0)
        // This satisfies: "if there is no unseen video repeat the first day video and continued like this"
        let cycleIndex = 0;
        let loopSafety = 0;
        const maxSafety = taskCount * 10;
        while (results.length < taskCount && matchedDbTasks.length > 0 && loopSafety < maxSafety) {
          loopSafety++;
          const t = matchedDbTasks[cycleIndex % matchedDbTasks.length];
          // Try to avoid adding duplicate tasks in the same daily allocation slot if we have enough available
          const alreadyAdded = results.some(r => r.baseTaskId === t.id);
          if (!alreadyAdded || results.length >= matchedDbTasks.length || loopSafety > matchedDbTasks.length) {
            results.push({
              id: `${t.id}-slot-${results.length}`,
              baseTaskId: t.id,
              title: t.title,
              url: t.url,
              commission: t.commission || commission,
              category: t.category || 'BOOK RATING',
              dbSource: true
            });
          }
          cycleIndex++;
        }

        // Save allocated tasks
        localStorage.setItem(assignStatusKey, 'true');
        localStorage.setItem(assignContentKey, JSON.stringify(results));
        setAssignedMissions(results);
        setIsAllocating(false);
        WebApp.HapticFeedback.notificationOccurred('success');
      }
    }, 600);
  };

  const handleClaimReward = async (task: any) => {
    setClaimError(null);
    if (selectedRating === 0 || !selectedTag) {
      setClaimError("Please choose a star rating and select a feedback tag first.");
      return;
    }

    if (claimedList.includes(task.id)) return;
    if (isLocked) return;

    // Check Ethiopian time limit BEFORE modifying state/localStorage so we don't lock the task
    const timeCheck = checkEthiopianTimeLimit();
    if (!timeCheck.isValid) {
      try {
        WebApp.HapticFeedback.notificationOccurred('error');
      } catch {}
      setClaimError(`Tasks can only be completed between 4 and 8 o'clock Ethiopian time. Current Ethiopian Time: ${timeCheck.currentTime} EAT.`);
      return;
    }

    // Call onTaskAction and await successful database write before recording the claim locally
    const success = await onTaskAction(task.title, task.commission, task.id);
    if (!success) {
      // If DB update failed or returned false, abort locally. The task remains claimable.
      return;
    }

    // Add to claimed lists only on success
    const updated = [...claimedList, task.id];
    setClaimedList(updated);
    localStorage.setItem(localClaimedKey, JSON.stringify(updated));

    setShowCongrats(task.title);

    // Reset rating form and auto-promote next unclaimed book into the header
    setSelectedRating(0);
    setHoverRating(0);
    setSelectedTag('');
    setClaimError(null);

    const nextUnclaimed = catalogItems.find(m => m && m.id !== task.id && !updated.includes(m.id));
    if (nextUnclaimed) {
      setFeaturedTaskId(nextUnclaimed.id);
    }

    setTimeout(() => {
      setShowCongrats(null);
    }, 2000);
  };

  function getYouTubeVideoId(url: string): string {
    if (!url) return '';
    try {
      if (url.includes('youtube.com/embed/')) {
        return url.split('youtube.com/embed/')[1]?.split('?')[0] || '';
      }
      if (url.includes('youtu.be/')) {
        return url.split('youtu.be/')[1]?.split('?')[0] || '';
      }
      if (url.includes('youtube.com/watch')) {
        return url.split('v=')[1]?.split('&')[0] || '';
      }
      if (url.includes('youtube.com/shorts/')) {
        return url.split('youtube.com/shorts/')[1]?.split('?')[0] || '';
      }
    } catch (err) {
      console.error("Url parsing error", err);
    }
    return '';
  }

  function isYouTubeUrl(url: string) {
    if (!url) return false;
    return url.includes('youtube.com') || url.includes('youtu.be');
  }

  function getYouTubeThumbnailUrl(url: string) {
    const id = getYouTubeVideoId(url);
    return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : '';
  }

  function getYouTubeEmbedUrl(url: string) {
    const id = getYouTubeVideoId(url);
    if (!id) return '';
    return `https://www.youtube.com/embed/${id}?autoplay=1&controls=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&disablekb=1&fs=0&cc_load_policy=0&cc_lang_pref=en`;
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

  if (isTrialExpired) {
    return (
      <div className="px-6 py-12 flex flex-col items-center justify-center min-h-[60vh] text-center space-y-6">
        <motion.div 
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="w-24 h-24 bg-rose-100 rounded-full flex items-center justify-center text-rose-600 mb-2"
        >
          <Lock size={48} className="stroke-[2.5]" />
        </motion.div>
        
        <div className="space-y-2">
          <h2 className="text-2xl font-black italic text-gray-900 uppercase tracking-tighter">Trial Period Expired</h2>
          <p className="text-xs font-bold text-gray-500 uppercase tracking-widest max-w-[280px] mx-auto leading-relaxed">
            Your 2-day free intern trial period has expired. Please upgrade your level to continue working and earning.
          </p>
        </div>

        <div className="bg-[#0A0F1E] border border-white/10 px-6 py-4 rounded-3xl w-full max-w-xs text-center">
          <p className="text-[10px] font-black text-amber-500 uppercase tracking-[0.2em] mb-1">Contract Status</p>
          <p className="text-sm font-black text-white">Trial Expired</p>
        </div>
      </div>
    );
  }

  // Auto-populate featured/unlimited grid even when daily limit is reached or before manual allocation
  return (
    <div className="px-3 sm:px-4 space-y-3 relative pb-8 pt-2 max-w-5xl mx-auto">
      {/* Success Animation congrats */}
      <AnimatePresence>
        {showCongrats && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.5 }}
            className="fixed inset-0 z-[150] flex items-center justify-center p-6 bg-blue-600/20 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ y: 20 }}
              animate={{ y: 0 }}
              className="bg-[#0D1222] border border-white/10 rounded-3xl p-8 text-center shadow-2xl space-y-4 max-w-xs w-full"
            >
              <div className="w-16 h-16 bg-emerald-500/20 rounded-full flex items-center justify-center text-emerald-400 mx-auto border border-emerald-500/30">
                <Check size={32} className="stroke-[3]" />
              </div>
              <div className="space-y-1">
                <h3 className="text-xl font-black text-white uppercase tracking-tight">{t('mission_success')}</h3>
                <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest leading-none mt-1">
                  Task Approved & Verified
                </p>
              </div>
              <div className="bg-emerald-500/10 border border-emerald-500/10 py-3 rounded-2xl">
                <p className="text-[8px] font-black text-emerald-400 uppercase tracking-widest leading-none">Standard Balance Updated</p>
                <p className="text-lg font-black text-emerald-400 mt-1">+ETB {commission.toFixed(2)}</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {(() => {
        const featuredBook =
          catalogItems.find(m => m.id === featuredTaskId) ||
          catalogItems.find(m => !claimedList.includes(m.id)) ||
          catalogItems[0] ||
          null;
        const gridBooks = featuredBook
          ? catalogItems.filter(m => m.id !== featuredBook.id)
          : [];
        const isFeaturedClaimed = featuredBook ? claimedList.includes(featuredBook.id) : false;
        const isFeaturedLocked = !isFeaturedClaimed && isLocked;
        const nextUnclaimedInGrid = gridBooks.find(m => !claimedList.includes(m.id));
        const remainingQuota = Math.max(0, taskCount - tasksClaimedToday);

        return (
          <>
            {/* Minimal Featured Book Cover Showcase & Rating Card */}
            {featuredBook && (
              <motion.div
                ref={playerSectionRef}
                key={`featured-book-${featuredBook.id}`}
                initial={{ opacity: 0.75, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className="scroll-mt-3 bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm"
              >
                {/* Book Showcase Header */}
                <div className="relative bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 p-3.5 sm:p-4 flex items-center gap-3.5">
                  <div className="w-[104px] sm:w-[120px] shrink-0">
                    <BookCoverArt book={featuredBook} size="featured" />
                  </div>

                  <div className="flex-1 min-w-0 text-white space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="bg-white/10 text-slate-200 text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums">
                        {tasksClaimedToday}/{taskCount}
                      </span>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className={cn(
                          "text-white text-[10px] font-bold px-2 py-0.5 rounded-md tabular-nums",
                          isFeaturedClaimed ? "bg-emerald-600" : isFeaturedLocked ? "bg-slate-600" : "bg-emerald-600"
                        )}>
                          {isFeaturedClaimed
                            ? 'Rated'
                            : `+ETB ${Number.isInteger(Number(featuredBook.commission)) ? Number(featuredBook.commission) : Number(Number(featuredBook.commission).toFixed(2))}`}
                        </span>
                        <a
                          href={`https://www.amazon.com/s?k=${encodeURIComponent(`${featuredBook.title} ${featuredBook.author}`)}&i=stripbooks`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[9px] font-black uppercase tracking-wider shadow-sm transition-colors active:scale-95 whitespace-nowrap"
                        >
                          <BookOpen size={10} />
                          READ NOW
                          <ExternalLink size={9} />
                        </a>
                      </div>
                    </div>

                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300 truncate">
                        {featuredBook.genre} • {featuredBook.year > 0 ? featuredBook.year : `${Math.abs(featuredBook.year)} BC`} • {featuredBook.pages}p
                      </p>
                      <h2 className="text-sm sm:text-base font-serif font-bold text-white leading-snug line-clamp-2 mt-0.5">
                        {featuredBook.title}
                      </h2>
                      <p className="text-[11px] text-slate-300 font-medium truncate">
                        by {featuredBook.author}
                      </p>
                    </div>

                    <p className="text-[10.5px] text-slate-300/90 leading-relaxed line-clamp-2">
                      {featuredBook.synopsis}
                    </p>
                  </div>
                </div>

                {/* Compact Rating & Claim Controls */}
                <div className="p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-1 flex-1 min-w-0">
                      Rate "{featuredBook.title}"
                    </p>
                    {isFeaturedClaimed ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold shrink-0">
                        <Check size={11} /> Claimed
                      </span>
                    ) : isFeaturedLocked ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[10px] font-bold shrink-0 tabular-nums">
                        <Lock size={10} /> {tasksClaimedToday}/{taskCount}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold shrink-0">
                        Ready
                      </span>
                    )}
                  </div>

                  {isFeaturedClaimed ? (
                    <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-2">
                      <span className="text-[11px] font-medium text-emerald-800">Already rated today</span>
                      {nextUnclaimedInGrid && !isLocked && (
                        <button
                          type="button"
                          onClick={() => handleSelectGridTask(nextUnclaimedInGrid.id)}
                          className="px-2.5 py-1 bg-emerald-600 text-white rounded-md text-[10px] font-semibold whitespace-nowrap active:scale-95 cursor-pointer"
                        >
                          Next Book
                        </button>
                      )}
                    </div>
                  ) : isFeaturedLocked ? (
                    <div className="flex items-center justify-between gap-2 bg-slate-100 rounded-lg px-3 py-2 text-[11px] text-slate-600">
                      <span className="font-medium truncate">
                        {currentLevel} limit reached ({tasksClaimedToday}/{taskCount})
                      </span>
                      <span className="font-bold text-slate-800 tabular-nums shrink-0">{timeLeft || 'Tomorrow'}</span>
                    </div>
                  ) : (
                    <>
                      {/* Inline stars */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => {
                                setSelectedRating(star);
                                setClaimError(null);
                              }}
                              onMouseEnter={() => setHoverRating(star)}
                              onMouseLeave={() => setHoverRating(0)}
                              className="p-0.5 transition-transform active:scale-90 cursor-pointer"
                              aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                            >
                              <Star
                                size={18}
                                className={cn(
                                  "transition-colors",
                                  star <= (hoverRating || selectedRating)
                                    ? "text-amber-500 fill-amber-400"
                                    : "text-slate-300"
                                )}
                              />
                            </button>
                          ))}
                        </div>
                        <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                          {remainingQuota} left today
                        </span>
                      </div>

                      {/* Book Rating Tags */}
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {[
                          "Great Plot",
                          "Inspiring",
                          "Well Written",
                          "Must Read",
                          "Insightful",
                          "Page Turner"
                        ].map((tag) => {
                          const isChosen = selectedTag === tag;
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                setSelectedTag(tag);
                                setClaimError(null);
                              }}
                              className={cn(
                                "px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-colors border whitespace-nowrap shrink-0 cursor-pointer",
                                isChosen
                                  ? "bg-blue-600 text-white border-blue-600"
                                  : "bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300"
                              )}
                            >
                              {tag}
                            </button>
                          );
                        })}
                      </div>

                      {claimError && (
                        <div className="bg-rose-50 border border-rose-100 text-rose-700 text-[11px] font-medium rounded-lg px-2.5 py-1.5">
                          {claimError}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleClaimReward(featuredBook)}
                        disabled={selectedRating === 0 || !selectedTag}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 px-3 rounded-xl font-semibold text-xs transition-all active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed min-h-[40px] cursor-pointer"
                      >
                        {`Submit Rating & Claim +ETB ${Number(featuredBook.commission).toFixed(2)}`}
                      </button>
                    </>
                  )}
                </div>
              </motion.div>
            )}

            {/* Unlimited 3-Column Book Cover Grid (rateable up to job level daily limit) */}
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
              {gridBooks.map((book, idx) => {
                const isClaimed = claimedList.includes(book.id);
                const isTileLocked = !isClaimed && isLocked;
                return (
                  <button
                    key={`grid-book-${book.id}`}
                    type="button"
                    onClick={() => handleSelectGridTask(book.id)}
                    className={cn(
                      "group text-left bg-white rounded-xl border overflow-hidden flex flex-col transition-all active:scale-[0.97] focus:outline-none cursor-pointer",
                      isClaimed
                        ? "border-slate-200/70 opacity-70"
                        : isTileLocked
                          ? "border-slate-200/80 opacity-80"
                          : "border-slate-200 hover:border-blue-400 shadow-[0_1px_3px_rgba(15,23,42,0.06)]"
                    )}
                  >
                    <div className="relative w-full overflow-hidden">
                      <BookCoverArt book={book} size="grid" />

                      {(isClaimed || isTileLocked) && (
                        <div className="absolute inset-0 bg-slate-950/35 flex items-center justify-center z-20">
                          {isClaimed ? (
                            <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow">
                              <Check size={13} className="stroke-[3]" />
                            </div>
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-slate-900/85 text-amber-400 flex items-center justify-center shadow">
                              <Lock size={12} />
                            </div>
                          )}
                        </div>
                      )}

                      <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-slate-950/75 text-white text-[8px] font-bold tabular-nums leading-none z-20">
                        #{idx + 1}
                      </span>
                      <span className={cn(
                        "absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-white text-[8px] font-bold tabular-nums leading-none z-20",
                        isClaimed ? "bg-emerald-600/95" : isTileLocked ? "bg-slate-700/95" : "bg-blue-600/95"
                      )}>
                        {isClaimed ? 'Done' : isTileLocked ? 'Locked' : `+${Number(book.commission).toFixed(0)}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Infinite scroll trigger */}
            <div ref={loadMoreRef} className="h-10 flex items-center justify-center">
              <span className="text-[10px] text-slate-400 font-medium">
                {loadingMoreBooks ? 'Loading more book covers...' : 'Scroll for more books'}
              </span>
            </div>
          </>
        );
      })()}

      <div className="pb-6" />
    </div>
  );
}

// Memory caches to eliminate repetitive Firestore reads for user stats task history
let globalHistoryCache: any[] | null = null;
let globalHistoryLastFetchedAt = 0;
let globalHistoryCachedUid = '';
let globalHistoryCachedClaimedCount = -1;

function ProfilePage({ 
  balance, 
  currentJobLevel, 
  handleAction, 
  t,
  userPhone,
  fullName,
  onInstallApp,
  tasksClaimedToday,
  avatarSeed,
  createdAt,
  avatarUrl,
  creditScore
}: { 
  balance: { income: number, personal: number, workDeposit: number, recommended: number, teamTasks: number }, 
  currentJobLevel: JobLevel, 
  handleAction: (a: string) => void, 
  t: any,
  userPhone: string,
  fullName: string,
  onInstallApp: () => void,
  tasksClaimedToday: number,
  avatarSeed?: string,
  createdAt?: string,
  avatarUrl?: string,
  creditScore?: number
}) {
  const [showFeeTooltip, setShowFeeTooltip] = useState(false);
  const [historyItems, setHistoryItems] = useState<any[]>([]);
  const [bonusItems, setBonusItems] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const getLuxuryAvatar = () => {
    if (avatarUrl && avatarUrl.startsWith('http')) {
      return avatarUrl;
    }
    const seed = encodeURIComponent(avatarSeed || userPhone || fullName || 'EarnOvaMember');
    return `https://api.dicebear.com/9.x/adventurer/svg?seed=${seed}&backgroundColor=b6e3f4`;
  };

  useEffect(() => {
    let active = true;
    const fetchHistory = async () => {
      const { getUserDocId } = await import('./lib/firebase');
      const uid = getUserDocId();
      if (!uid) {
        setLoadingHistory(false);
        return;
      }

      // Try reading previous local copy immediately to prevent blank renders or quota error crash
      let localBackup: any[] = [];
      try {
        const stored = localStorage.getItem(`earnova_stats_history_${uid}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            localBackup = parsed.map(item => ({
              ...item,
              date: item.dateStr ? new Date(item.dateStr) : null
            }));
          }
        }
      } catch (e) {
        console.warn("localStorage history read error:", e);
      }

      // Check if same user state is already in memory cache and fresh (under 5 mins) to abort query
      if (
        globalHistoryCache && 
        globalHistoryCachedUid === uid && 
        globalHistoryCachedClaimedCount === tasksClaimedToday &&
        (Date.now() - globalHistoryLastFetchedAt < 300000)
      ) {
        if (active) {
          setHistoryItems(globalHistoryCache);
          setLoadingHistory(false);
        }
        return;
      }

      try {
        const { collection, getDocs, query, where, limit } = await import('firebase/firestore');
        const { db } = await import('./lib/firebase');

        const q = query(
          collection(db, 'taskHistory'),
          where('userId', '==', uid),
          limit(1000)
        );
        const snapshot = await getDocs(q);
        if (!active) return;

        const items: any[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          let dateObj: Date | null = null;
          if (data.timestamp) {
            dateObj = data.timestamp.toDate ? data.timestamp.toDate() : new Date(data.timestamp);
          }
          items.push({
            id: d.id,
            commission: Number(data.commission) || 0,
            date: dateObj
          });
        });

        items.sort((a, b) => {
          const tA = a.date ? a.date.getTime() : 0;
          const tB = b.date ? b.date.getTime() : 0;
          return tB - tA;
        });

        // Query all bonuses starting since day one
        const qb = query(
          collection(db, 'bonuses'),
          where('userId', '==', uid),
          limit(1000)
        );
        const bonusSnapshot = await getDocs(qb);
        if (!active) return;

        const bItems: any[] = [];
        bonusSnapshot.forEach((d) => {
          const data = d.data();
          let dateObj: Date | null = null;
          if (data.timestamp) {
            dateObj = data.timestamp.toDate ? data.timestamp.toDate() : new Date(data.timestamp);
          }
          bItems.push({
            id: d.id,
            amount: Number(data.amount) || 0,
            type: data.type || '',
            date: dateObj
          });
        });

        bItems.sort((a, b) => {
          const tA = a.date ? a.date.getTime() : 0;
          const tB = b.date ? b.date.getTime() : 0;
          return tB - tA;
        });

        setBonusItems(bItems);

        // Update memory cache
        globalHistoryCache = items;
        globalHistoryLastFetchedAt = Date.now();
        globalHistoryCachedUid = uid;
        globalHistoryCachedClaimedCount = tasksClaimedToday;

        // Backup to localStorage
        try {
          const serialized = items.map(it => ({
            id: it.id,
            commission: it.commission,
            dateStr: it.date ? it.date.toISOString() : null
          }));
          localStorage.setItem(`earnova_stats_history_${uid}`, JSON.stringify(serialized));
          
          const serializedBonuses = bItems.map(it => ({
            id: it.id,
            amount: it.amount,
            type: it.type || '',
            dateStr: it.date ? it.date.toISOString() : null
          }));
          localStorage.setItem(`earnova_stats_bonuses_${uid}`, JSON.stringify(serializedBonuses));
        } catch (e) {
          console.warn("localStorage history write error:", e);
        }

        if (active) {
          setHistoryItems(items);
        }
      } catch (err) {
        console.error("Error fetching task history for stats (capped fallback used):", err);
        if (active && localBackup.length > 0) {
          setHistoryItems(localBackup);
        }
        try {
          const storedB = localStorage.getItem(`earnova_stats_bonuses_${uid}`);
          if (storedB && active) {
            const parsed = JSON.parse(storedB);
            if (Array.isArray(parsed)) {
              setBonusItems(parsed.map(b => ({
                id: b.id,
                amount: b.amount,
                type: b.type || '',
                date: b.dateStr ? new Date(b.dateStr) : null
              })));
            }
          }
        } catch (e) {}
      } finally {
        if (active) setLoadingHistory(false);
      }
    };

    fetchHistory();
    return () => {
      active = false;
    };
  }, [tasksClaimedToday]);

  const matchedJob = JOBS.find(j => j.level === currentJobLevel) || JOBS[0];

  // Precise date calculations based on local time
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 59, 999);

  // Calendar week starting Monday
  const dayOfWeek = now.getDay();
  const distanceToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - distanceToMonday);
  weekStart.setHours(0, 0, 0, 0);

  // Calendar month starting 1st
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  monthStart.setHours(0, 0, 0, 0);

  let dbTodaySum = 0;
  let dbYesterdaySum = 0;
  let dbWeekSum = 0;
  let dbMonthSum = 0;

  historyItems.forEach((item) => {
    if (item.date) {
      const time = item.date.getTime();
      if (time >= todayStart.getTime() && time <= todayEnd.getTime()) {
        dbTodaySum += item.commission;
      }
      if (time >= yesterdayStart.getTime() && time <= yesterdayEnd.getTime()) {
        dbYesterdaySum += item.commission;
      }
      if (time >= weekStart.getTime()) {
        dbWeekSum += item.commission;
      }
      if (time >= monthStart.getTime()) {
        dbMonthSum += item.commission;
      }
    }
  });

  let refBonusTodaySum = 0;
  let refBonusYesterdaySum = 0;
  let refBonusWeekSum = 0;
  let refBonusMonthSum = 0;
  bonusItems.forEach((b) => {
    if (b.type === 'referral_bonus' && b.date) {
      const time = b.date.getTime();
      const amt = Number(b.amount) || 0;
      if (time >= todayStart.getTime() && time <= todayEnd.getTime()) {
        refBonusTodaySum += amt;
      }
      if (time >= yesterdayStart.getTime() && time <= yesterdayEnd.getTime()) {
        refBonusYesterdaySum += amt;
      }
      if (time >= weekStart.getTime()) {
        refBonusWeekSum += amt;
      }
      if (time >= monthStart.getTime()) {
        refBonusMonthSum += amt;
      }
    }
  });

  const todayTaskIncomeValue = tasksClaimedToday * matchedJob.eachOrder;
  const todayOverallIncome = Math.max(dbTodaySum, todayTaskIncomeValue) + refBonusTodaySum;
  const yesterdayOverallIncome = dbYesterdaySum + refBonusYesterdaySum;
  const weeklyOverallIncome = Math.max(dbWeekSum, Math.max(dbTodaySum, todayTaskIncomeValue)) + refBonusWeekSum;
  const monthlyOverallIncome = Math.max(dbMonthSum, Math.max(dbWeekSum, Math.max(dbTodaySum, todayTaskIncomeValue))) + refBonusMonthSum;

  const totalOverallIncome = balance.income + (balance.recommended || 0) + (balance.teamTasks || 0);

  const registrationDateStr = createdAt ? new Date(createdAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }) : 'Jun 28, 2026';

  const isInternUser = currentJobLevel === JobLevel.INTERN || String(currentJobLevel).toUpperCase() === 'INTERN';
  const endContractDateStr = createdAt ? new Date(new Date(createdAt).getTime() + (isInternUser ? 2 : 365) * 24 * 60 * 60 * 1000).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }) : (isInternUser ? 'Jun 30, 2026' : 'Jun 28, 2027');

  let totalCommissionsEarned = 0;
  historyItems.forEach((item) => {
    totalCommissionsEarned += item.commission;
  });

  let totalBonusesEarned = 0;
  bonusItems.forEach((b) => {
    totalBonusesEarned += b.amount;
  });

  const lifetimeGeneratedSum = totalCommissionsEarned + totalBonusesEarned + (balance.recommended || 0) + (balance.teamTasks || 0);

  const sections = [
    { label: 'Invitation', action: 'INVITATION', icon: Share2, color: 'text-indigo-600', bg: 'bg-indigo-50' },
    { label: 'Gift', action: 'GIFT_BOX', icon: Gift, color: 'text-rose-600', bg: 'bg-rose-50' },
    { label: t('financial_record'), action: t('financial_record'), icon: ScrollText, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: t('support_center'), action: t('support_center'), icon: HelpCircle, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'About us', action: 'About us', icon: FileText, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'Onboarding Tour', action: 'Onboarding Tour', icon: Star, color: 'text-amber-600', bg: 'bg-amber-50' },
  ];

  let formattedPhone = userPhone || '';
  if (formattedPhone && !formattedPhone.startsWith('+') && !formattedPhone.startsWith('guest_')) {
    const clean = formattedPhone.trim().replace(/\s+/g, '');
    if (clean.startsWith('09') && clean.length === 10) {
      formattedPhone = `+251 ${clean.slice(1, 4)} ${clean.slice(4, 7)} ${clean.slice(7)}`;
    } else if (clean.startsWith('9') && clean.length === 9) {
      formattedPhone = `+251 ${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6)}`;
    } else {
      formattedPhone = `+251 ${clean}`;
    }
  }

  const displayUserId = (() => {
    const raw = (userPhone || '').trim();
    if (!raw || raw.startsWith('guest_')) return fullName || 'Member';
    const stripped = raw.replace(/\s+/g, '').replace(/^\+?251/, '').replace(/^0/, '');
    return stripped || formattedPhone || fullName || 'Member';
  })();
  const isRegularMember = isRegularUserLevel(currentJobLevel);
  const displayCreditScore = creditScore !== undefined && creditScore !== null ? Number(creditScore).toFixed(1) : '9.3';
  const identityLabel = isRegularMember ? 'General Employee' : 'Intern Member';

  return (
    <div className="pb-12 space-y-4 overflow-x-hidden">
      {/* Full-Width Gradient Profile Header (reference layout, existing blue/indigo/slate palette) */}
      <div className="relative bg-gradient-to-b from-blue-100 via-blue-50/90 to-slate-50 px-5 pt-4 pb-16">
        {/* Top-Right Action Icons (Message w/ red dot + Settings) */}
        <div className="flex items-center justify-end gap-2 mb-1">
          <button
            type="button"
            onClick={() => handleAction('Settings')}
            className="p-2 rounded-full text-slate-600 hover:bg-white/60 active:scale-90 transition-all"
            aria-label="Settings"
          >
            <Settings size={19} />
          </button>
          <button
            type="button"
            onClick={() => handleAction('Support Messages')}
            className="relative p-1.5 rounded-full text-slate-800 hover:bg-white/60 active:scale-90 transition-all"
            aria-label="Messages"
          >
            <MessageCircle size={23} className="stroke-[1.9]" />
            <span className="absolute top-0 right-0 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none flex items-center justify-center border border-white shadow-sm">
              1
            </span>
          </button>
        </div>

        {/* Main Identity Row: Avatar | Phone + Credit + Identity | Winged Rank Crest */}
        <div className="flex items-center gap-3.5">
          {/* Clickable Circular Avatar */}
          <button
            type="button"
            onClick={() => handleAction('Change Avatar')}
            className="relative w-[74px] h-[74px] rounded-full shrink-0 group cursor-pointer active:scale-95 transition-transform"
            title="Change Avatar"
          >
            <div className="w-full h-full rounded-full overflow-hidden bg-blue-50 border-[3px] border-white shadow-md">
              <img src={getLuxuryAvatar()} alt="Avatar" className="w-full h-full object-cover" />
            </div>
            <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-blue-600 text-white border-2 border-white shadow-sm flex items-center justify-center group-hover:bg-blue-700">
              <User size={11} className="stroke-[2.5]" />
            </span>
          </button>

          {/* Center User Details */}
          <div className="flex-1 min-w-0 space-y-1">
            <h2 className="text-[22px] font-extrabold text-slate-900 tracking-tight leading-none font-mono truncate">
              {displayUserId}
            </h2>
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-600 leading-tight pt-0.5">
              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 text-emerald-600 shrink-0">
                <Shield size={11} className="fill-emerald-500 text-emerald-600" />
              </span>
              <span>
                Credit score : <span className="text-slate-800 font-bold">{displayCreditScore}</span>
              </span>
            </p>
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-600 leading-tight">
              <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-blue-100 text-blue-600 shrink-0">
                <User size={11} className="stroke-[2.5]" />
              </span>
              <span className="truncate">
                Identity : <span className="text-slate-800 font-bold">{identityLabel}</span>
              </span>
            </p>
          </div>

          {/* Right Winged Crest Rank Badge */}
          <div className="flex flex-col items-center shrink-0 pl-1">
            <svg width="54" height="40" viewBox="0 0 64 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="drop-shadow-sm">
              {/* Left Wing */}
              <path d="M6 12C14 14 20 18 24 23C18 23 12 22 7 18C11 24 17 28 24 30C18 32 13 31 9 28C14 34 20 36 27 36L24 17C19 14 12 12 6 12Z" fill="#2563EB" opacity="0.88" />
              {/* Right Wing */}
              <path d="M58 12C50 14 44 18 40 23C46 23 52 22 57 18C53 24 47 28 40 30C46 32 51 31 55 28C50 34 44 36 37 36L40 17C45 14 52 12 58 12Z" fill="#2563EB" opacity="0.88" />
              {/* Center Shield */}
              <path d="M32 6L43 11V24C43 32 37.5 38.5 32 42C26.5 38.5 21 32 21 24V11L32 6Z" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="2" />
              <path d="M32 11L39 14.2V23.5C39 29.2 35.4 33.8 32 36.4C28.6 33.8 25 29.2 25 23.5V14.2L32 11Z" fill="#FFFFFF" />
              {/* Center Gem */}
              <path d="M32 17L36.5 23L32 30L27.5 23L32 17Z" fill="#4F46E5" />
            </svg>
            <span className="text-[12px] font-black text-blue-700 tracking-tight uppercase leading-none mt-0.5">
              {currentJobLevel}
            </span>
          </div>
        </div>
      </div>

      {/* Overlapping Dual-Wallet Summary Card */}
      <div className="px-4 -mt-11 relative z-10 space-y-3">
        <div className="bg-white rounded-2xl shadow-md border border-slate-200/80 overflow-hidden">
          <div className="grid grid-cols-2 items-center relative py-4 px-2">
            {/* Income Wallet */}
            <div className="flex flex-col items-center justify-center text-center px-2 space-y-1.5">
              <p className="text-[12px] font-bold text-slate-900 leading-tight">{t('nav_income')}</p>
              <p className="text-[18px] font-black text-blue-600 tabular-nums leading-none">
                ETB {balance.income.toFixed(2)}
              </p>
            </div>
            {/* Center Vertical Divider */}
            <div className="absolute left-1/2 top-4 bottom-4 w-px bg-slate-200 -translate-x-1/2" aria-hidden="true" />
            {/* Personal Wallet */}
            <div className="flex flex-col items-center justify-center text-center px-2 space-y-1.5">
              <p className="text-[12px] font-bold text-slate-900 leading-tight">{t('balance_personal')}</p>
              <p className="text-[18px] font-black text-indigo-600 tabular-nums leading-none">
                ETB {balance.personal.toFixed(2)}
              </p>
            </div>
          </div>

          <div className="border-t border-slate-100 py-2.5 px-4 text-center">
            <p className="text-[11px] font-semibold text-blue-600 tabular-nums">
              Effective date: {registrationDateStr} ~ {endContractDateStr}
            </p>
          </div>
        </div>

        {/* Keep Recharge / Withdraw Actions with existing colors */}
        <div className="grid grid-cols-2 gap-3">
          <button 
            onClick={() => handleAction('RECHARGE')}
            className="flex items-center justify-center gap-2 bg-gray-900 text-white py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-transform group shadow-sm"
          >
            <ArrowDownCircle size={18} className="text-blue-400 group-hover:scale-110 transition-transform" />
            {t('btn_recharge')}
          </button>
          <div className="relative">
            <button 
              onClick={() => handleAction('WITHDRAW')}
              className="w-full flex items-center justify-center gap-2 bg-white border-2 border-gray-100 text-gray-900 py-3.5 rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-transform group shadow-sm"
            >
              <ArrowUpCircle size={18} className="text-rose-500 group-hover:scale-110 transition-transform" />
              {t('btn_withdraw')}
            </button>
            
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowFeeTooltip(!showFeeTooltip);
              }}
              className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-500 hover:bg-rose-600 text-white rounded-full flex items-center justify-center border border-white shadow-md transition-all active:scale-90"
              title="Service Fee Info"
            >
              <Info size={10} className="stroke-[3]" />
            </button>

            {showFeeTooltip && (
              <div className="absolute bottom-full right-0 mb-3 w-56 bg-slate-900 text-white p-3.5 rounded-2xl shadow-xl z-50 text-[10px] uppercase font-black tracking-wider leading-relaxed border border-white/10 animate-fade-in">
                <div className="relative">
                  <p className="text-amber-400 mb-1 flex items-center gap-1">
                    <ShieldAlert size={12} className="shrink-0 animate-pulse text-amber-400" />
                    10% Withdrawal Fee
                  </p>
                  <p className="text-gray-300 font-medium normal-case tracking-normal leading-normal">
                    A 10% service fee is deducted on Income Wallet withdrawals. Personal Wallet has 0% fee.
                  </p>
                  <button 
                    type="button" 
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowFeeTooltip(false);
                    }}
                    className="mt-2 text-rose-400 hover:text-rose-300 underline block text-[9px] font-bold text-left italic"
                  >
                    Got it, thanks
                  </button>
                  <div className="absolute top-[calc(100%+14px)] right-3 w-3 h-3 bg-slate-900 border-r border-b border-white/10 rotate-45" style={{ marginTop: '-20px' }} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="px-4 grid grid-cols-2 gap-2">
        {[
          { label: t('balance_income'), value: todayOverallIncome.toFixed(2), color: "text-blue-600 font-semibold" },
          { label: "Yesterday", value: yesterdayOverallIncome.toFixed(2), color: "text-blue-600 font-semibold" },
          { label: "This month", value: monthlyOverallIncome.toFixed(2), color: "text-blue-600 font-semibold" },
          { label: "This week", value: weeklyOverallIncome.toFixed(2), color: "text-blue-600 font-semibold" },
          { label: t('balance_total'), value: totalOverallIncome.toFixed(2), color: "text-blue-600 font-semibold" },
          { label: t('balance_work'), value: balance.workDeposit.toLocaleString(), color: "text-blue-600 font-semibold" },
        ].map((stat, idx) => (
          <div 
            key={`profile-stat-${stat.label}-${idx}`} 
            className="bg-white p-3 rounded-2xl flex flex-col items-center justify-center text-center space-y-1 border border-gray-100 shadow-sm"
          >
            <p className="text-[8px] font-black text-gray-400 uppercase tracking-tight leading-none h-4 flex items-center">{stat.label}</p>
            <p className={cn("text-md font-black", stat.color)}>{stat.value}</p>
          </div>
        ))}
      </div>

      {/* Account Settings Row */}
      <div className="px-4">
        <button
          type="button"
          onClick={() => handleAction('Account Settings')}
          className="w-full bg-gradient-to-r from-gray-900 to-slate-800 hover:from-gray-800 hover:to-slate-700 rounded-2xl px-4 py-3 shadow-md border border-slate-700 flex items-center justify-between active:scale-[0.99] transition-all cursor-pointer group"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-blue-500/20 rounded-xl flex items-center justify-center text-blue-400 shrink-0">
              <Settings size={17} />
            </div>
            <span className="text-xs font-black text-white uppercase tracking-wider">
              Account Settings
            </span>
          </div>
          <ChevronRight size={18} className="text-slate-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
        </button>
      </div>

      {/* Menu Sections */}
      <div className="px-4 grid grid-cols-3 gap-y-4 gap-x-3">
        {sections.map((section, idx) => (
          <button
            key={`profile-menu-${section.label}-${idx}`}
            onClick={() => handleAction(section.action || section.label)}
            className="w-full flex flex-col items-center justify-center gap-2 py-3 px-2 rounded-2xl bg-white border border-gray-100 shadow-sm group cursor-pointer active:scale-95 transition-transform"
          >
            <div className={cn("w-11 h-11 rounded-full flex items-center justify-center shadow-sm transform transition-transform group-active:scale-90", section.bg, section.color)}>
              <section.icon size={20} />
            </div>
            <span className="text-[9.5px] font-black text-gray-700 tracking-tight text-center leading-tight uppercase">
              {section.label}
            </span>
          </button>
        ))}
      </div>

      {/* Logout */}
      <div className="px-4">
        <button onClick={() => handleAction('Logout')} className="w-full bg-white border border-gray-100 text-gray-400 py-3 rounded-2xl font-black text-xs flex items-center justify-center gap-2 shadow-sm active:bg-gray-50 transition-colors uppercase tracking-widest">
          Log out
        </button>
      </div>
      <div className="pb-8" />
    </div>
  );
}
