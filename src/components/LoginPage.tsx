import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Phone, 
  Lock, 
  User, 
  Globe, 
  ArrowRight, 
  Loader2, 
  AlertCircle, 
  Sparkles,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import WebApp from '@twa-dev/sdk';
import { Language } from '../translations';
import {
  REGISTER_BONUS_AMOUNT,
  captureInviteCodeFromCurrentUrl,
  clearPendingInviteCode,
  maskInviterPhone,
  resolveInviteCodeToPhone,
} from '../utils/inviteGiftCodeEngine';
import { saveVerifiedInviterForPhone } from '../utils/inviteStorage';
import { checkDbBackendHealth, useDbBackendStatus } from '../utils/dbStatus';
import { sha256Pin } from '../utils/verificationEngine';
import loginHeroImg from '../assets/images/earnlink_banner_digital_1798397777301.jpg';

const safeHaptic = (fn: () => void) => {
  try {
    fn();
  } catch {
    // Ignore haptic errors outside Telegram WebApp
  }
};

interface LoginPageProps {
  currentLang: Language;
  setCurrentLang: (l: Language) => void;
  t: any;
  onLoginSuccess?: () => void;
}

export function LoginPage({ currentLang, setCurrentLang, t, onLoginSuccess }: LoginPageProps) {
  const initialInviteCapture = captureInviteCodeFromCurrentUrl();

  const [invitedBy, setInvitedBy] = useState(() => initialInviteCapture.code || '');
  const [inviteAutoDetected, setInviteAutoDetected] = useState<boolean>(() => Boolean(initialInviteCapture.code));

  const [activeTab, setActiveTab] = useState<'LOGIN' | 'REGISTER'>(() => {
    return initialInviteCapture.code ? 'REGISTER' : 'LOGIN';
  });

  const dbStatus = useDbBackendStatus();
  const isLocalFallbackMode = dbStatus === 'local';

  const resolvedInvitedBy = invitedBy.trim() ? resolveInviteCodeToPhone(invitedBy) : null;

  const [phone, setPhone] = useState(() => {
    try {
      return localStorage.getItem('earnova_remembered_phone') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState(() => {
    try {
      return localStorage.getItem('earnova_remembered_password') || '';
    } catch {
      return '';
    }
  });
  const [fullName, setFullName] = useState('');
  const [passkey, setPasskey] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return localStorage.getItem('earnova_remember_me') !== 'false';
    } catch {
      return true;
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showLangs, setShowLangs] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  // Dirty state trackers for real-time validation feedback as they type
  const [isPhoneDirty, setIsPhoneDirty] = useState(false);
  const [isPasswordDirty, setIsPasswordDirty] = useState(false);
  const [isFullNameDirty, setIsFullNameDirty] = useState(false);
  const [isPasskeyDirty, setIsPasskeyDirty] = useState(false);
  const [isInviteCodeDirty, setIsInviteCodeDirty] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showPasskey, setShowPasskey] = useState(false);
  const [showRecoveryNewPassword, setShowRecoveryNewPassword] = useState(false);

  const getPhoneErrorString = (val: string) => {
    const clean = val.trim().replace(/\s+/g, '');
    if (!clean) {
      return currentLang === 'AM' ? 'ስልክ ቁጥር ያስፈልጋል' : 'Phone number is required';
    }
    if (!/^[0-9+]+$/.test(clean)) {
      return currentLang === 'AM' ? 'ትክክለኛ ቁጥሮች ብቻ ያስገቡ' : 'Only digits and + are allowed';
    }
    if (clean.length < 9) {
      return currentLang === 'AM' ? 'ስልክ ቁጥር ቢያንስ 9 ዲጂት መሆን አለበት' : 'Phone number must be at least 9 digits';
    }
    if (clean.length > 15) {
      return currentLang === 'AM' ? 'ስልክ ቁጥር በጣም ረጅም ነው' : 'Phone number is too long';
    }
    return null;
  };

  const getPasswordErrorString = (val: string) => {
    if (!val) {
      return currentLang === 'AM' ? 'የይለፍ ቃል ያስፈልጋል' : 'Password is required';
    }
    if (val.length < 4) {
      return currentLang === 'AM' ? 'የይለፍ ቃል ቢያንስ 4 ቁምፊዎች መሆን አለበት' : 'Password must be at least 4 characters';
    }
    return null;
  };

  const getFullNameErrorString = (val: string) => {
    if (!val.trim()) {
      return currentLang === 'AM' ? 'እባክዎ ሙሉ ስምዎን ያስገቡ' : 'Please enter your full name';
    }
    if (val.trim().length < 3) {
      return currentLang === 'AM' ? 'ሙሉ ስም ቢያንስ 3 ቁምፊዎች መሆን አለበት' : 'Full name must be at least 3 characters';
    }
    return null;
  };

  const getPasskeyErrorString = (val: string) => {
    const clean = val.trim();
    if (!clean) {
      return currentLang === 'AM' ? 'የደህንነት ፓስኪ ያስፈልጋል' : 'Security passkey is required';
    }
    if (clean.length < 4) {
      return currentLang === 'AM' ? 'ፓስኪ ቢያንስ 4 ቁምፊዎች መሆን አለበት' : 'Passkey must be at least 4 characters';
    }
    return null;
  };

  const getInviteCodeErrorString = (val: string, currentPhone?: string, requireLocalVerify = isLocalFallbackMode) => {
    const clean = val.trim();
    if (!requireLocalVerify) {
      // When online Neon database is active, invitation code is optional — works normally.
      if (!clean) return null;
      const resolved = resolveInviteCodeToPhone(clean);
      const phoneDigits = String(currentPhone || '').replace(/\D/g, '').slice(-9);
      const candidateDigits = (resolved.valid && resolved.inviterPhone ? resolved.inviterPhone : clean).replace(/\D/g, '').slice(-9);
      if (phoneDigits.length >= 9 && candidateDigits.length >= 9 && phoneDigits === candidateDigits) {
        return currentLang === 'AM' ? 'የራስዎን የግብዣ ኮድ መጠቀም አይችሉም።' : 'You cannot use your own invitation code.';
      }
      return null;
    }
    if (!clean) {
      return currentLang === 'AM' ? 'ለመመዝገብ የግብዣ ኮድ ያስፈልጋል' : 'Invitation code is required to register';
    }
    const resolved = resolveInviteCodeToPhone(clean);
    if (!resolved.valid || !resolved.inviterPhone) {
      return currentLang === 'AM' ? 'የተሳሳተ የግብዣ ኮድ ነው። ትክክለኛ የግብዣ ኮድ ያስገቡ።' : 'Invalid invitation code. Please enter a valid invite code.';
    }
    const phoneDigits = String(currentPhone || '').replace(/\D/g, '').slice(-9);
    const inviterDigits = resolved.inviterPhone.replace(/\D/g, '').slice(-9);
    if (phoneDigits.length >= 9 && inviterDigits.length >= 9 && phoneDigits === inviterDigits) {
      return currentLang === 'AM' ? 'የራስዎን የግብዣ ኮድ መጠቀም አይችሉም።' : 'You cannot use your own invitation code.';
    }
    return null;
  };

  // Live computed validator outputs
  const phoneError = isPhoneDirty ? getPhoneErrorString(phone) : null;
  const passwordError = isPasswordDirty ? getPasswordErrorString(forgotMode ? recoveryNewPassword : password) : null;
  const fullNameError = isFullNameDirty ? getFullNameErrorString(fullName) : null;
  const passkeyError = isPasskeyDirty ? getPasskeyErrorString(passkey) : null;
  const inviteCodeError = isInviteCodeDirty ? getInviteCodeErrorString(invitedBy, phone) : null;

  const langs: { id: Language; label: string }[] = [
    { id: 'EN', label: 'English' },
    { id: 'AM', label: 'አማርኛ' },
    { id: 'OR', label: 'Afaan Oromoo' },
    { id: 'SO', label: 'Af-Soomaali' },
  ];

  const handleLanguageChange = (lang: Language) => {
    setCurrentLang(lang);
    setShowLangs(false);
    safeHaptic(() => WebApp.HapticFeedback.selectionChanged());
  };

  const validateInputs = (requireLocalVerify = isLocalFallbackMode) => {
    // Explicitly set all to true to show real-time comments upon submission attempts
    setIsPhoneDirty(true);
    setIsPasswordDirty(true);
    setIsFullNameDirty(true);
    setIsPasskeyDirty(true);
    setIsInviteCodeDirty(true);

    const phoneErr = getPhoneErrorString(phone);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return false;
    }
    if (forgotMode) {
      const passkeyErr = getPasskeyErrorString(passkey);
      if (passkeyErr) {
        setErrorMsg(passkeyErr);
        return false;
      }
      const newPwdErr = getPasswordErrorString(recoveryNewPassword);
      if (newPwdErr) {
        setErrorMsg(newPwdErr);
        return false;
      }
      return true;
    }
    const passwordErr = getPasswordErrorString(password);
    if (passwordErr) {
      setErrorMsg(passwordErr);
      return false;
    }
    if (activeTab === 'REGISTER') {
      const fullNameErr = getFullNameErrorString(fullName);
      if (fullNameErr) {
        setErrorMsg(fullNameErr);
        return false;
      }
      const passkeyErr = getPasskeyErrorString(passkey);
      if (passkeyErr) {
        setErrorMsg(passkeyErr);
        return false;
      }
      const inviteErr = getInviteCodeErrorString(invitedBy, phone, requireLocalVerify);
      if (inviteErr) {
        setErrorMsg(inviteErr);
        return false;
      }
    }
    return true;
  };

  const getPhoneVariations = (phoneStr: string): string[] => {
    const clean = phoneStr.trim().replace(/\s+/g, '');
    const variations: string[] = [clean];
    if (clean.startsWith('+251')) {
      const withoutPart = clean.slice(4);
      variations.push(withoutPart);
      variations.push('0' + withoutPart);
    } else if (clean.startsWith('251')) {
      const withoutPart = clean.slice(3);
      variations.push(withoutPart);
      variations.push('0' + withoutPart);
    }
    if (clean.startsWith('0')) {
      const withoutZero = clean.slice(1);
      variations.push(withoutZero);
      variations.push('+251' + withoutZero);
      variations.push('251' + withoutZero);
    } else {
      variations.push('0' + clean);
      variations.push('+251' + clean);
      variations.push('251' + clean);
    }
    return Array.from(new Set(variations));
  };

  const handleRecoverPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!validateInputs()) return;

    const cleanPhone = phone.trim().replace(/\s+/g, '');
    const cleanPasskey = passkey.trim();
    const newPwd = recoveryNewPassword.trim();

    setIsLoading(true);
    safeHaptic(() => WebApp.HapticFeedback.impactOccurred('medium'));

    try {
      const phoneVars = getPhoneVariations(cleanPhone);
      let userData: any = null;
      let resolvedPhone = cleanPhone;
      let usingLocalFallback = false;

      try {
        const snaps = await Promise.all(
          phoneVars.map(async (variation) => {
            const varSnap = await getDoc(doc(db, 'users', variation));
            return { variation, varSnap };
          })
        );
        const matched = snaps.find((item) => item.varSnap.exists());
        if (matched) {
          userData = matched.varSnap.data();
          resolvedPhone = matched.variation;
        }
      } catch (dbErr) {
        handleFirestoreError(dbErr, OperationType.GET, `users/${cleanPhone}`);
        usingLocalFallback = true;
        try {
          const localProfilesStr = localStorage.getItem('earnova_local_profiles');
          const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
          for (const variation of phoneVars) {
            if (localProfiles[variation]) {
              userData = localProfiles[variation];
              resolvedPhone = variation;
              break;
            }
          }
        } catch {}
      }

      if (!userData) {
        setErrorMsg(currentLang === 'AM' ? 'ስልክ ቁጥሩ አልተመዘገበም' : 'Phone number is not registered.');
        safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
        return;
      }

      const storedHash = String(userData.passkeyHash || '').trim();
      const storedLegacy = String(userData.passkey || '').trim();

      if (!storedHash && !storedLegacy) {
        setErrorMsg(
          currentLang === 'AM'
            ? 'ለዚህ መለያ ፓስኪ አልተዘጋጀም። እባክዎ የደንበኛ አገልግሎትን ያነጋግሩ።'
            : 'No passkey is set for this account yet. Please contact Support.'
        );
        safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
        return;
      }

      const inputHash = sha256Pin(cleanPasskey);
      const isMatch = (storedHash && inputHash === storedHash) || (storedLegacy && cleanPasskey === storedLegacy);
      if (!isMatch) {
        setErrorMsg(currentLang === 'AM' ? 'የተሳሳተ ፓስኪ ነው። እባክዎ እንደገና ይሞክሩ።' : 'Incorrect passkey. Please try again.');
        safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
        return;
      }

      if (!usingLocalFallback) {
        await updateDoc(doc(db, 'users', resolvedPhone), {
          password: newPwd,
          ...(storedHash ? {} : { passkeyHash: inputHash, hasPasskey: true }),
        });
      }

      try {
        const localProfilesStr = localStorage.getItem('earnova_local_profiles');
        const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
        if (localProfiles[resolvedPhone]) {
          localProfiles[resolvedPhone] = {
            ...localProfiles[resolvedPhone],
            password: newPwd,
            passkeyHash: inputHash,
            hasPasskey: true,
          };
          localStorage.setItem('earnova_local_profiles', JSON.stringify(localProfiles));
        }
      } catch {}

      safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('success'));
      setPhone(resolvedPhone);
      setPassword(newPwd);
      setRecoveryNewPassword('');
      setPasskey('');
      setIsPasskeyDirty(false);
      setIsPasswordDirty(false);
      setForgotMode(false);
      setActiveTab('LOGIN');
      setSuccessMsg(
        currentLang === 'AM'
          ? 'የይለፍ ቃልዎ በተሳካ ሁኔታ ተቀይሯል! ለመግባት Sign In ይጫኑ።'
          : 'Password reset successfully! Tap Sign In to continue.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reset password. Please try again.');
      safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const liveDbStatus = activeTab === 'REGISTER' && dbStatus === 'checking'
      ? await checkDbBackendHealth()
      : dbStatus;
    const requireLocalVerify = liveDbStatus !== 'online';
    if (!validateInputs(requireLocalVerify)) return;

    const cleanPhone = phone.trim().replace(/\s+/g, '');

    setIsLoading(true);
    safeHaptic(() => WebApp.HapticFeedback.impactOccurred('medium'));

    try {
      let userData: any = null;
      let usingLocalFallback = false;
      let resolvedPhone = cleanPhone;

      const isAdminPhone =
        cleanPhone === '0926193920' ||
        cleanPhone === '926193920' ||
        cleanPhone === '+251926193920' ||
        cleanPhone === '251926193920';

      if (isAdminPhone) {
        const inputPassword = (password || '').trim();
        let existingAdminData: any = null;

        try {
          const adminRef = doc(db, 'users', '0926193920');
          const userSnap = await getDoc(adminRef);
          if (userSnap.exists()) {
            existingAdminData = userSnap.data();
          }
        } catch (adminReadErr) {
          handleFirestoreError(adminReadErr, OperationType.GET, 'users/0926193920');
          console.warn("Admin profile lookup failed, using default local profile:", adminReadErr);
          usingLocalFallback = true;
        }

        const expectedPassword = String(existingAdminData?.password || '85212121').trim();
        if (inputPassword !== expectedPassword) {
          setErrorMsg(currentLang === 'AM' ? 'የተሳሳተ የይለፍ ቃል ያስገቡ' : 'Wrong password. Please try again.');
          safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
          return;
        }

        if (existingAdminData) {
          userData = existingAdminData;
        } else {
          userData = {
            personal: 0.00,
            income: 0.00,
            workDeposit: 0.00,
            status: 'active',
            currentLevel: 'VIP5',
            phoneNumber: '0926193920',
            fullName: 'Admin Council',
            password: expectedPassword,
            invitedBy: '',
            createdAt: new Date().toISOString()
          };
          if (!usingLocalFallback) {
            try {
              const adminRef = doc(db, 'users', '0926193920');
              await setDoc(adminRef, userData);
            } catch (adminWriteErr) {
              handleFirestoreError(adminWriteErr, OperationType.WRITE, 'users/0926193920');
              console.warn("Admin profile save failed, continuing with local session:", adminWriteErr);
            }
          }
        }
        resolvedPhone = '0926193920';
        localStorage.setItem('earnova_logged_in_phone', resolvedPhone);
      } else {
        // Normal profile lookup with parallel variations support
        const phoneVars = getPhoneVariations(cleanPhone);
        try {
          const snaps = await Promise.all(
            phoneVars.map(async (variation) => {
              const varSnap = await getDoc(doc(db, 'users', variation));
              return { variation, varSnap };
            })
          );
          const matched = snaps.find((item) => item.varSnap.exists());
          if (matched) {
            userData = matched.varSnap.data();
            resolvedPhone = matched.variation;
          }
        } catch (dbErr: any) {
          handleFirestoreError(dbErr, OperationType.GET, `users/${cleanPhone}`);
          console.warn("Firestore access query limit or connection offline. Activating localStorage registry fallback:", dbErr);
          usingLocalFallback = true;
          
          try {
            const localProfilesStr = localStorage.getItem('earnova_local_profiles');
            const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
            for (const variation of phoneVars) {
              if (localProfiles[variation]) {
                userData = localProfiles[variation];
                resolvedPhone = variation;
                break;
              }
            }
          } catch (cacheErr) {
            console.error("Local profile cache access issue:", cacheErr);
          }
        }

        if (activeTab === 'LOGIN') {
          if (!userData) {
            if (usingLocalFallback) {
              console.log("No local profile found during quota timeout. Auto-registering local user to bypass block.");
            } else {
              setErrorMsg(currentLang === 'AM' ? 'ስልክ ቁጥሩ አልተመዘገበም' : 'Phone number is not registered. Please sign up.');
              safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
              return;
            }
          }

          if (userData) {
            const storedPassword = String(userData.password || '');
            const inputPassword = String(password || '');
            if (storedPassword !== inputPassword && storedPassword.trim() !== inputPassword.trim()) {
              setErrorMsg(
                currentLang === 'AM'
                  ? 'የተሳሳተ የይለፍ ቃል ነው። በፓስኪዎ ለመመለስ "Forgot Password?" ይጫኑ።'
                  : 'Incorrect password. Use "Forgot Password?" with your passkey to recover.'
              );
              safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
              return;
            }
            localStorage.setItem('earnova_logged_in_phone', resolvedPhone);
          } else {
            const cleanInvitedBy = invitedBy.trim();
            const localRegisterProfile = {
              personal: REGISTER_BONUS_AMOUNT,
              income: 0.00,
              workDeposit: 0.00,
              onboardingClaimed: true,
              status: 'active',
              currentLevel: 'INTERN',
              phoneNumber: resolvedPhone,
              fullName: fullName.trim() || 'User ' + resolvedPhone.slice(-4),
              password: password.trim(),
              invitedBy: cleanInvitedBy,
              createdAt: new Date().toISOString()
            };
            
            try {
              const localProfilesStr = localStorage.getItem('earnova_local_profiles');
              const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
              localProfiles[resolvedPhone] = localRegisterProfile;
              localStorage.setItem('earnova_local_profiles', JSON.stringify(localProfiles));
            } catch (err) {}

            localStorage.setItem('earnova_logged_in_phone', resolvedPhone);
          }
        } else {
          // REGISTER
          if (userData && !usingLocalFallback) {
            setErrorMsg(
              currentLang === 'AM'
                ? 'ይህ ስልክ ቁጥር አስቀድሞ ተመዝግቧል። እባክዎ ይግቡ ወይም በፓስኪዎ የይለፍ ቃል ይቀይሩ።'
                : 'Phone number is already registered. Please Sign In or recover your password with your passkey.'
            );
            safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
            return;
          } else {
            const rawInviteInput = invitedBy.trim();
            const needsLocalVerify = usingLocalFallback || liveDbStatus !== 'online';
            const resolved = rawInviteInput ? resolveInviteCodeToPhone(rawInviteInput) : null;

            if (needsLocalVerify && (!resolved || !resolved.valid || !resolved.inviterPhone)) {
              setErrorMsg(
                currentLang === 'AM'
                  ? 'ለመመዝገብ ትክክለኛ የግብዣ ኮድ ያስፈልጋል።'
                  : 'A valid invitation code is required to register.'
              );
              safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
              return;
            }

            let cleanInvitedBy = '';
            let cleanInvitedByCode = '';
            let verifiedInviterName = '';
            let verifiedInviterMaskedPhone = '';

            if (resolved?.valid && resolved.inviterPhone) {
              cleanInvitedBy = resolved.inviterPhone;
              cleanInvitedByCode = resolved.code || rawInviteInput;
              verifiedInviterName = resolved.inviterName || '';
              verifiedInviterMaskedPhone = resolved.maskedPhone || maskInviterPhone(cleanInvitedBy);
            } else if (rawInviteInput) {
              // Online mode: accept optional plain inviter phone/code normally
              cleanInvitedBy = rawInviteInput.replace(/\s+/g, '');
              cleanInvitedByCode = rawInviteInput;
              verifiedInviterMaskedPhone = maskInviterPhone(cleanInvitedBy);
            }

            // Prevent self-referral when an inviter is provided
            if (
              cleanInvitedBy &&
              cleanInvitedBy.replace(/\D/g, '').slice(-9).length >= 9 &&
              cleanInvitedBy.replace(/\D/g, '').slice(-9) === resolvedPhone.replace(/\D/g, '').slice(-9)
            ) {
              setErrorMsg(
                currentLang === 'AM'
                  ? 'የራስዎን የግብዣ ኮድ መጠቀም አይችሉም።'
                  : 'You cannot use your own invitation code.'
              );
              safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
              return;
            }

            // Best-effort lookup of inviter name when an inviter was supplied
            if (cleanInvitedBy && !verifiedInviterName) {
              for (const candidate of getPhoneVariations(cleanInvitedBy)) {
                try {
                  const invSnap = await getDoc(doc(db, 'users', candidate));
                  if (invSnap.exists()) {
                    const invData: any = invSnap.data();
                    if (invData?.fullName) {
                      verifiedInviterName = String(invData.fullName).trim();
                      break;
                    }
                  }
                } catch {}
              }
            }
            if (cleanInvitedBy && !verifiedInviterName) {
              verifiedInviterName = 'Member';
            }

            const newUserProfile = {
              personal: REGISTER_BONUS_AMOUNT, // 100 ETB registration welcome bonus
              income: 0.00,
              workDeposit: 0.00,
              onboardingClaimed: true,
              status: 'active',
              currentLevel: 'INTERN',
              phoneNumber: resolvedPhone,
              fullName: fullName.trim(),
              password: password.trim(),
              passkeyHash: sha256Pin(passkey.trim()),
              hasPasskey: true,
              invitedBy: cleanInvitedBy,
              invitedByCode: cleanInvitedByCode,
              verifiedInviterName,
              verifiedInviterMaskedPhone,
              createdAt: new Date().toISOString()
            };

            // Persist new registrations to server PostgreSQL store
            try {
              const targetRef = doc(db, 'users', resolvedPhone);
              await setDoc(targetRef, newUserProfile);
              userData = newUserProfile;
            } catch (writeErr: any) {
              handleFirestoreError(writeErr, OperationType.CREATE, `users/${resolvedPhone}`);
              console.warn("Firestore sign up failed, registering locally:", writeErr);
              if (writeErr?.code === 'permission-denied') {
                setErrorMsg(
                  currentLang === 'AM'
                    ? 'መለያ መፍጠር አልተቻለም፡ የዳታቤዝ ፈቃድ ተከልክሏል።'
                    : 'Registration blocked by database permissions. Please try again later.'
                );
                safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
                return;
              }
            }

            // Save verified inviter inside the app when provided (especially required in local mode)
            if (cleanInvitedBy) {
              try {
                await saveVerifiedInviterForPhone({
                  phone: resolvedPhone,
                  inviterName: verifiedInviterName || 'Member',
                  inviterPhone: cleanInvitedBy,
                  inviterMaskedPhone: verifiedInviterMaskedPhone || maskInviterPhone(cleanInvitedBy),
                });
              } catch (invSaveErr) {
                console.warn('Could not persist verified inviter state:', invSaveErr);
              }
              clearPendingInviteCode();
            }

            // Always back up profile in locally persistent storage
            try {
              const localProfilesStr = localStorage.getItem('earnova_local_profiles');
              const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
              localProfiles[resolvedPhone] = newUserProfile;
              localStorage.setItem('earnova_local_profiles', JSON.stringify(localProfiles));
            } catch (err) {}

            // Store in localStorage as logged in
            localStorage.setItem('earnova_logged_in_phone', resolvedPhone);
          }
        }
      }

      // Sync user records with memory
      try {
        const localProfilesStr = localStorage.getItem('earnova_local_profiles');
        const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
        if (userData && localProfiles[resolvedPhone]) {
          localProfiles[resolvedPhone] = { ...localProfiles[resolvedPhone], ...userData };
          localStorage.setItem('earnova_local_profiles', JSON.stringify(localProfiles));
        }
      } catch (err) {}

      if (rememberMe) {
        localStorage.setItem('earnova_remember_me', 'true');
        localStorage.setItem('earnova_remembered_phone', resolvedPhone);
        localStorage.setItem('earnova_remembered_password', password.trim());
      } else {
        localStorage.setItem('earnova_remember_me', 'false');
        localStorage.removeItem('earnova_remembered_phone');
        localStorage.removeItem('earnova_remembered_password');
      }

      safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('success'));
      setIsSuccess(true);
      
      // Delay before proceeding to trigger success animation nicely
      setTimeout(() => {
        if (onLoginSuccess) {
          onLoginSuccess();
        }
      }, 1500);
    } catch (err: any) {
      console.warn('Authentication issue:', err);
      setErrorMsg(err?.message || 'Authentication failed. Please try again.');
      safeHaptic(() => WebApp.HapticFeedback.notificationOccurred('error'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-slate-50 flex flex-col lg:grid lg:grid-cols-2 relative">
      {/* Desktop Editorial Visual Panel */}
      <div className="hidden lg:flex relative flex-col justify-between p-12 overflow-hidden bg-slate-950 text-white min-h-full">
        <img
          src={loginHeroImg}
          alt="Modern glass skyline in Addis Ababa at dusk"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/35" />

        <div className="relative z-10 flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center overflow-hidden shadow-md shrink-0">
            <img src="/pwa-192x192.png" alt="Sunshine's Library" className="w-full h-full object-cover" />
          </div>
          <span className="font-bold text-xl tracking-tight text-white">Sunshine's Library</span>
        </div>

        <div className="relative z-10 max-w-md space-y-4">
          <h2 className="text-3xl font-bold leading-tight tracking-tight text-balance">
            Rate books daily, track earnings, and grow your balance in one place.
          </h2>
          <p className="text-sm text-slate-200/90 leading-relaxed">
            Built for fast, reliable use across English, Amharic, Afaan Oromoo, and Af-Soomaali.
          </p>
        </div>

        <div className="relative z-10 text-xs text-slate-300/80">
          © {new Date().getFullYear()} Sunshine's Library
        </div>
      </div>

      {/* Form Column */}
      <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 relative min-h-full lg:min-h-0">
      {/* Language Selector in Header */}
      <div className="flex justify-between lg:justify-end items-center relative z-50">
        <div className="flex lg:hidden items-center gap-2">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center overflow-hidden shadow-sm shrink-0">
            <img src="/pwa-192x192.png" alt="Sunshine's Library" className="w-full h-full object-cover" />
          </div>
          <span className="text-slate-900 font-bold text-lg tracking-tight">Sunshine's Library</span>
        </div>

        <div className="relative">
          <button 
            type="button"
            onClick={() => setShowLangs(!showLangs)} 
            className="flex items-center gap-1 text-blue-600 font-black px-3 py-1.5 bg-white border border-blue-100 rounded-full text-xs shadow-sm active:scale-95 transition-transform"
          >
            <Globe size={14} />
            {langs.find(l => l.id === currentLang)?.label.split(' ')[0]}
          </button>
          
          <AnimatePresence>
            {showLangs && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowLangs(false)} />
                <motion.div 
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  className="absolute right-0 mt-2 bg-white rounded-2xl shadow-xl border border-gray-100 p-1.5 min-w-[130px] z-20"
                >
                  {langs.map((l) => (
                    <button
                      type="button"
                      key={l.id}
                      onClick={() => handleLanguageChange(l.id)}
                      className="w-full text-left px-3.5 py-2 rounded-xl text-xs font-black tracking-tight hover:bg-blue-50 text-gray-700 transition-colors"
                    >
                      {l.label}
                    </button>
                  ))}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {isSuccess ? (
          <motion.div 
            key="auth-success-screen"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex-1 flex flex-col items-center justify-center text-center space-y-4 max-w-sm mx-auto"
          >
            <div className="w-20 h-20 bg-emerald-50 rounded-full flex items-center justify-center text-emerald-600 border border-emerald-100 animate-bounce">
              <CheckCircle2 size={40} />
            </div>
            <div>
              <h2 className="text-2xl font-black text-blue-950 uppercase tracking-tight italic">
                {activeTab === 'REGISTER'
                  ? (currentLang === 'AM' ? 'መለያዎ ተፈጥሯል!' : 'Account Created!')
                  : (currentLang === 'AM' ? 'እንኳን ደህና መጡ!' : 'Welcome Back!')}
              </h2>
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mt-1">
                {currentLang === 'AM' ? 'መለያዎ በተሳካ ሁኔታ ተገናኝቷል' : 'AUTHENTICATED SECURELY'}
              </p>
            </div>
          </motion.div>
        ) : (
          <motion.div 
            key="auth-main-card"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="my-10 max-w-sm w-full mx-auto space-y-6 z-10"
          >
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 leading-tight text-balance">
                {forgotMode
                  ? (currentLang === 'AM' ? 'የይለፍ ቃል መልሶ ማግኛ' : 'Recover Password')
                  : activeTab === 'LOGIN'
                  ? (currentLang === 'AM' ? 'ወደ መለያዎ ይግቡ' : "Sign in to Sunshine's Library")
                  : (currentLang === 'AM' ? 'መለያ ይፍጠሩ' : 'Create your account')}
              </h1>
              <p className="text-xs text-slate-500 max-w-[290px] mx-auto leading-relaxed">
                {forgotMode
                  ? (currentLang === 'AM'
                      ? 'አዲስ የይለፍ ቃል ለማዘጋጀት ስልክ ቁጥርዎን እና ፓስኪዎን ያስገቡ'
                      : 'Enter your phone number and security passkey to set a new login password.')
                  : currentLang === 'AM'
                  ? 'በኢትዮጵያ ቀዳሚው የቪዲዮ ማስታወቂያ ግምገማ ህብረተሰብ'
                  : 'Enter your phone number and password to continue.'}
              </p>
            </div>

            {/* Success Display */}
            <AnimatePresence>
              {successMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-2xl flex items-start gap-3"
                >
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] font-bold text-emerald-800 leading-snug">{successMsg}</p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Error Display */}
            <AnimatePresence>
              {errorMsg && (
                <motion.div 
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="bg-rose-50 border border-rose-100 p-3.5 rounded-2xl flex items-start gap-3"
                >
                  <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] font-bold text-rose-700 leading-snug uppercase">{errorMsg}</p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Tab switchers */}
            {!forgotMode && (
            <div className="flex bg-white border border-blue-100/60 p-1.5 rounded-2xl shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('LOGIN');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                  safeHaptic(() => WebApp.HapticFeedback.selectionChanged());
                }}
                className={`flex-1 py-3.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-300 ${
                  activeTab === 'LOGIN' 
                    ? 'bg-blue-600 text-white shadow-md' 
                    : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50/30'
                }`}
              >
                {currentLang === 'AM' ? 'ግባ' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('REGISTER');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                  safeHaptic(() => WebApp.HapticFeedback.selectionChanged());
                }}
                className={`flex-1 py-3.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-300 ${
                  activeTab === 'REGISTER' 
                    ? 'bg-blue-600 text-white shadow-md' 
                    : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50/30'
                }`}
              >
                {currentLang === 'AM' ? 'ተመዝገብ' : 'Register'}
              </button>
            </div>
            )}

            {/* Submission Form / Notice */}
            {forgotMode ? (
              <form onSubmit={handleRecoverPassword} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest pl-1">
                    {currentLang === 'AM' ? 'ስልክ ቁጥር' : 'Phone Number'}
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setIsPhoneDirty(true);
                      }}
                      onBlur={() => setIsPhoneDirty(true)}
                      placeholder="0912345678"
                      className={`w-full bg-white border ${
                        phoneError ? 'border-rose-500 focus:border-rose-500' : 'border-blue-50 focus:border-blue-500'
                      } focus:bg-white p-4 pl-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all text-left`}
                    />
                    <Phone size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${phoneError ? 'text-rose-500' : 'text-gray-400'}`} />
                  </div>
                  {phoneError && (
                    <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="text-[10px] font-bold text-rose-500 pl-1">
                      {phoneError}
                    </motion.p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest pl-1">
                    {currentLang === 'AM' ? 'የደህንነት ፓስኪ' : 'Security Passkey'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPasskey ? 'text' : 'password'}
                      value={passkey}
                      onChange={(e) => {
                        setPasskey(e.target.value);
                        setIsPasskeyDirty(true);
                      }}
                      onBlur={() => setIsPasskeyDirty(true)}
                      placeholder={currentLang === 'AM' ? 'ሲመዘገቡ ያስገቡትን ፓስኪ ያስገቡ' : 'Enter your saved passkey'}
                      className={`w-full bg-white border ${
                        passkeyError ? 'border-rose-500 focus:border-rose-500' : 'border-blue-50 focus:border-blue-500'
                      } focus:bg-white p-4 pl-12 pr-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all`}
                    />
                    <KeyRound size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${passkeyError ? 'text-rose-500' : 'text-gray-400'}`} />
                    <button
                      type="button"
                      onClick={() => {
                        setShowPasskey(!showPasskey);
                        safeHaptic(() => WebApp.HapticFeedback.impactOccurred('light'));
                      }}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                    >
                      {showPasskey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {passkeyError && (
                    <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="text-[10px] font-bold text-rose-500 pl-1">
                      {passkeyError}
                    </motion.p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest pl-1">
                    {currentLang === 'AM' ? 'አዲስ የይለፍ ቃል' : 'New Password'}
                  </label>
                  <div className="relative">
                    <input
                      type={showRecoveryNewPassword ? 'text' : 'password'}
                      value={recoveryNewPassword}
                      onChange={(e) => {
                        setRecoveryNewPassword(e.target.value);
                        setIsPasswordDirty(true);
                      }}
                      onBlur={() => setIsPasswordDirty(true)}
                      placeholder="••••••••"
                      className={`w-full bg-white border ${
                        passwordError ? 'border-rose-500 focus:border-rose-500' : 'border-blue-50 focus:border-blue-500'
                      } focus:bg-white p-4 pl-12 pr-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all`}
                    />
                    <Lock size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${passwordError ? 'text-rose-500' : 'text-gray-400'}`} />
                    <button
                      type="button"
                      onClick={() => {
                        setShowRecoveryNewPassword(!showRecoveryNewPassword);
                        safeHaptic(() => WebApp.HapticFeedback.impactOccurred('light'));
                      }}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                    >
                      {showRecoveryNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {passwordError && (
                    <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="text-[10px] font-bold text-rose-500 pl-1">
                      {passwordError}
                    </motion.p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3.5 px-5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-all disabled:opacity-50 mt-2 min-h-[48px]"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>{currentLang === 'AM' ? 'የይለፍ ቃል ቀይር' : 'Reset Password'}</span>
                      <ArrowRight size={16} className="stroke-[2.5]" />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setForgotMode(false);
                    setErrorMsg(null);
                    setIsPasskeyDirty(false);
                    setIsPasswordDirty(false);
                  }}
                  className="w-full text-center text-xs font-bold text-slate-500 hover:text-blue-600 py-2"
                >
                  {currentLang === 'AM' ? 'ወደ መግቢያ ተመለስ' : 'Back to Sign In'}
                </button>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {activeTab === 'REGISTER' && (
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest pl-1">
                    {currentLang === 'AM' ? 'ሙሉ ስም' : 'Full Name'}
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        setIsFullNameDirty(true);
                      }}
                      onBlur={() => setIsFullNameDirty(true)}
                      placeholder={currentLang === 'AM' ? 'ሙሉ ስምዎን ያስገቡ' : 'Enter your full name'}
                      className={`w-full bg-white border ${
                        fullNameError ? 'border-rose-500 focus:border-rose-500' : 'border-blue-50 focus:border-blue-500'
                      } focus:bg-white p-4 pl-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all text-left`}
                    />
                    <User size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${fullNameError ? 'text-rose-500' : 'text-gray-400'}`} />
                  </div>
                  {fullNameError && (
                    <motion.p 
                      initial={{ opacity: 0, y: -4 }} 
                      animate={{ opacity: 1, y: 0 }} 
                      className="text-[10px] font-bold text-rose-500 pl-1"
                    >
                      {fullNameError}
                    </motion.p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest pl-1">{currentLang === 'AM' ? 'ስልክ ቁጥር' : 'Phone Number'}</label>
                <div className="relative">
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setIsPhoneDirty(true);
                    }}
                    onBlur={() => setIsPhoneDirty(true)}
                    placeholder="0912345678"
                    className={`w-full bg-white border ${
                      phoneError ? 'border-rose-500 focus:border-rose-500' : 'border-blue-50 focus:border-blue-500'
                    } focus:bg-white p-4 pl-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all text-left`}
                  />
                  <Phone size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${phoneError ? 'text-rose-500' : 'text-gray-400'}`} />
                </div>
                {phoneError && (
                  <motion.p 
                    initial={{ opacity: 0, y: -4 }} 
                    animate={{ opacity: 1, y: 0 }} 
                    className="text-[10px] font-bold text-rose-500 pl-1"
                  >
                    {phoneError}
                  </motion.p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest pl-1">{currentLang === 'AM' ? 'የይለፍ ቃል' : 'Password'}</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setIsPasswordDirty(true);
                    }}
                    onBlur={() => setIsPasswordDirty(true)}
                    placeholder="••••••••"
                    className={`w-full bg-white border ${
                      passwordError ? 'border-rose-500 focus:border-rose-500' : 'border-blue-50 focus:border-blue-500'
                    } focus:bg-white p-4 pl-12 pr-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all`}
                  />
                  <Lock size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${passwordError ? 'text-rose-500' : 'text-gray-400'}`} />
                  <button
                    type="button"
                    onClick={() => {
                      setShowPassword(!showPassword);
                      safeHaptic(() => WebApp.HapticFeedback.impactOccurred('light'));
                    }}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {passwordError && (
                  <motion.p 
                    initial={{ opacity: 0, y: -4 }} 
                    animate={{ opacity: 1, y: 0 }} 
                    className="text-[10px] font-bold text-rose-500 pl-1"
                  >
                    {passwordError}
                  </motion.p>
                )}
                {activeTab === 'LOGIN' && (
                  <div className="flex justify-end pr-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMode(true);
                        setErrorMsg(null);
                        setSuccessMsg(null);
                        setIsPasswordDirty(false);
                        setIsPasskeyDirty(false);
                        safeHaptic(() => WebApp.HapticFeedback.selectionChanged());
                      }}
                      className="text-[10px] font-bold text-blue-600 hover:text-blue-700 underline underline-offset-2"
                    >
                      {currentLang === 'AM' ? 'የይለፍ ቃል ረሱ? በፓስኪ ይመልሱ' : 'Forgot Password? Recover with Passkey'}
                    </button>
                  </div>
                )}
              </div>

              {activeTab === 'REGISTER' && (
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest pl-1">
                    {currentLang === 'AM' ? 'የደህንነት ፓስኪ (ለይለፍ ቃል መልሶ ማግኛ)' : 'Security Passkey (For Recovery)'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPasskey ? 'text' : 'password'}
                      value={passkey}
                      onChange={(e) => {
                        setPasskey(e.target.value);
                        setIsPasskeyDirty(true);
                      }}
                      onBlur={() => setIsPasskeyDirty(true)}
                      placeholder={currentLang === 'AM' ? 'ቢያንስ 4 ቁምፊዎች ፓስኪ ይፍጠሩ' : 'Create a passkey (min 4 characters)'}
                      className={`w-full bg-white border ${
                        passkeyError ? 'border-rose-500 focus:border-rose-500' : 'border-blue-50 focus:border-blue-500'
                      } focus:bg-white p-4 pl-12 pr-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all`}
                    />
                    <KeyRound size={16} className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${passkeyError ? 'text-rose-500' : 'text-gray-400'}`} />
                    <button
                      type="button"
                      onClick={() => {
                        setShowPasskey(!showPasskey);
                        safeHaptic(() => WebApp.HapticFeedback.impactOccurred('light'));
                      }}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                    >
                      {showPasskey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {passkeyError ? (
                    <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="text-[10px] font-bold text-rose-500 pl-1">
                      {passkeyError}
                    </motion.p>
                  ) : (
                    <p className="text-[10px] text-slate-400 pl-1">
                      {currentLang === 'AM'
                        ? 'የመግቢያ የይለፍ ቃልዎን ከረሱ በዚህ ፓስኪ መመለስ ይችላሉ።'
                        : 'Save this passkey to recover your login password anytime.'}
                    </p>
                  )}
                </div>
              )}

              {activeTab === 'REGISTER' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between pl-1 pr-1">
                    <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest">
                      {isLocalFallbackMode
                        ? (currentLang === 'AM' ? 'የግብዣ ኮድ (ግዴታ)' : 'Invitation Code (Required)')
                        : (currentLang === 'AM' ? 'የግብዣ ኮድ (አማራጭ)' : 'Invitation Code (Optional)')}
                      {isLocalFallbackMode && <span className="text-rose-500"> *</span>}
                    </label>
                    {inviteAutoDetected && invitedBy.trim() && (
                      <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <CheckCircle2 size={10} />
                        {currentLang === 'AM' ? 'በራስ-ሰር ተገኝቷል' : 'Auto-detected'}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      value={invitedBy}
                      onChange={(e) => {
                        setInvitedBy(e.target.value);
                        setInviteAutoDetected(false);
                        setIsInviteCodeDirty(true);
                      }}
                      onBlur={() => setIsInviteCodeDirty(true)}
                      placeholder={
                        isLocalFallbackMode
                          ? (currentLang === 'AM' ? 'የግብዣ ኮድ ያስገቡ (ግዴታ)' : 'Enter invitation code (required)')
                          : (currentLang === 'AM' ? 'የግብዣ ኮድ ወይም ስልክ ቁጥር (አማራጭ)' : 'Enter invitation code or phone (optional)')
                      }
                      className={`w-full bg-white border ${
                        inviteCodeError
                          ? 'border-rose-500 focus:border-rose-500'
                          : resolvedInvitedBy?.valid
                          ? 'border-emerald-400 focus:border-emerald-500'
                          : 'border-blue-50 focus:border-blue-500'
                      } focus:bg-white p-4 pl-12 rounded-2xl text-xs font-bold text-gray-900 shadow-sm focus:outline-none transition-all text-left`}
                    />
                    <Sparkles
                      size={16}
                      className={`absolute left-4 top-1/2 -translate-y-1/2 ${
                        inviteCodeError
                          ? 'text-rose-500'
                          : resolvedInvitedBy?.valid
                          ? 'text-emerald-500'
                          : 'text-gray-400'
                      }`}
                    />
                  </div>
                  {inviteCodeError ? (
                    <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="text-[10px] font-bold text-rose-500 pl-1">
                      {inviteCodeError}
                    </motion.p>
                  ) : resolvedInvitedBy?.valid ? (
                    <p className="text-[10px] font-bold text-emerald-700 pl-1 flex items-center gap-1">
                      <CheckCircle2 size={11} />
                      {resolvedInvitedBy.inviterName
                        ? currentLang === 'AM'
                          ? `ጋባዥ፡ ${resolvedInvitedBy.inviterName} (${resolvedInvitedBy.maskedPhone || maskInviterPhone(resolvedInvitedBy.inviterPhone)}) — በራስ-ሰር ይረጋገጣል`
                          : `Invited by ${resolvedInvitedBy.inviterName} (${resolvedInvitedBy.maskedPhone || maskInviterPhone(resolvedInvitedBy.inviterPhone)}) · Auto-verified after sign up`
                        : currentLang === 'AM'
                        ? `የግብዣ ኮድ ተረጋግጧል (${resolvedInvitedBy.maskedPhone || maskInviterPhone(resolvedInvitedBy.inviterPhone)}) — ከምዝገባ በኋላ በራስ-ሰር ይረጋገጣል`
                        : `Invitation code valid (${resolvedInvitedBy.maskedPhone || maskInviterPhone(resolvedInvitedBy.inviterPhone)}) · Auto-verified after sign up`}
                    </p>
                  ) : (
                    <p className="text-[10px] text-slate-400 pl-1">
                      {isLocalFallbackMode
                        ? (currentLang === 'AM'
                          ? 'ከምዝገባ በኋላ ጋባዥዎ በመተግበሪያው ውስጥ በራስ-ሰር ይረጋገጣል።'
                          : 'Local verification is required — enter a valid invitation code.')
                        : (currentLang === 'AM'
                          ? 'የጋባዥ ኮድ ካለዎት ያስገቡ፣ ከሌለዎት በቀጥታ መመዝገብ ይችላሉ።'
                          : 'Optional — leave blank to register normally.')}
                    </p>
                  )}
                </div>
              )}

              <div className="flex items-center pl-1 py-1">
                <label className="flex items-center gap-2.5 cursor-pointer group">
                  <div className="relative">
                    <input
                      type="checkbox"
                      id="remember-me-checkbox"
                      checked={rememberMe}
                      onChange={(e) => {
                        setRememberMe(e.target.checked);
                        try {
                          WebApp.HapticFeedback.selectionChanged();
                        } catch {}
                      }}
                      className="sr-only"
                    />
                    <div className={`w-4 h-4 rounded flex items-center justify-center border transition-all ${
                      rememberMe 
                        ? 'bg-blue-600 border-blue-600 text-white' 
                        : 'bg-white border-blue-100 group-hover:border-blue-300'
                    }`}>
                      {rememberMe && (
                        <svg className="w-2.5 h-2.5 fill-none" viewBox="0 0 24 24">
                          <polyline points="4 12 9 17 20 6" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </div>
                  </div>
                  <span className="text-[9px] font-black text-gray-500 uppercase tracking-widest select-none">
                    {currentLang === 'AM' ? 'የይለፍ ቃል አስታውስ' : currentLang === 'OR' ? 'Na Yaadadhu' : currentLang === 'SO' ? 'I xasuuso' : 'Remember Me'}
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3.5 px-5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-all disabled:opacity-50 mt-2 whitespace-nowrap min-h-[48px]"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>
                      {activeTab === 'LOGIN'
                        ? (currentLang === 'AM' ? 'ግባ' : 'Sign In')
                        : (currentLang === 'AM' ? 'መለያ ፍጠር' : 'Create Account')}
                    </span>
                    <ArrowRight size={16} className="stroke-[2.5]" />
                  </>
                )}
              </button>
            </form>
            )}

            {/* Footer space alignment */}
            <div className="pt-1"></div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer copyright */}
      <div className="text-center z-10 pt-4 border-t border-slate-200/70">
        <p className="text-xs text-slate-400">
          © {new Date().getFullYear()} Sunshine's Library
        </p>
      </div>
      </div>
    </div>
  );
}
