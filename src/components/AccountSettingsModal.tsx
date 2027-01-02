import { motion, AnimatePresence } from 'motion/react';
import { X, Lock, Mail, Phone, ChevronRight, CheckCircle2, Shield, Eye, EyeOff, User, Image, Download, Shuffle, KeyRound } from 'lucide-react';
import { useState, useEffect } from 'react';
import WebApp from '@twa-dev/sdk';
import { cn } from '../lib/utils';
import { AdminCouncil } from './AdminCouncil';
import { auth, isUserAdmin, db, getUserDocId } from '../lib/firebase';
import { sha256Pin } from '../utils/verificationEngine';

const AVATAR_STYLES = [
  { id: 'adventurer', label: 'Characters' },
  { id: 'avataaars', label: 'Classic' },
  { id: 'micah', label: 'Modern' },
  { id: 'lorelei', label: 'Illustrated' },
  { id: 'personas', label: 'Personas' },
  { id: 'fun-emoji', label: 'Emoji' },
] as const;

const AVATAR_BG_COLORS = ['b6e3f4', 'c0aede', 'd1d4f9', 'ffd5dc', 'ffdfbf', 'c7f9cc'];

const BASE_AVATAR_SEEDS = [
  'Abebe', 'Selam', 'Dawit', 'Hana',
  'Yonas', 'Mekdes', 'Biniam', 'Sara',
  'Elias', 'Rahel', 'Kidus', 'Lydia',
];

export function buildDiceBearAvatarUrl(style: string, seed: string, bgHex = 'b6e3f4'): string {
  return `https://api.dicebear.com/9.x/${encodeURIComponent(style)}/svg?seed=${encodeURIComponent(seed)}&backgroundColor=${bgHex}`;
}

interface AccountSettingsModalProps {
  onClose: () => void;
  t: any;
  initialView?: SettingView;
  onInstallApp?: () => void;
  onAvatarUpdated?: (avatarUrl: string, avatarSeed: string) => void;
}

type SettingView = 'MENU' | 'PASSWORD' | 'PASSKEY' | 'EMAIL' | 'PHONE' | 'ADMIN' | 'NAME' | 'AVATAR' | 'APP';

export function AccountSettingsModal({ onClose, t, initialView, onInstallApp, onAvatarUpdated }: AccountSettingsModalProps) {
  const [view, setView] = useState<SettingView>(initialView || 'MENU');
  const [isSuccess, setIsSuccess] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState('');
  const [isSubmittingName, setIsSubmittingName] = useState(false);

  const [avatarStyle, setAvatarStyle] = useState<string>('adventurer');
  const [avatarBatch, setAvatarBatch] = useState<number>(0);
  const [selectedAvatarSeed, setSelectedAvatarSeed] = useState('Abebe');
  const [selectedAvatarUrl, setSelectedAvatarUrl] = useState(() =>
    buildDiceBearAvatarUrl('adventurer', 'Abebe', AVATAR_BG_COLORS[0])
  );
  const [avatarError, setAvatarError] = useState('');
  const [isSubmittingAvatar, setIsSubmittingAvatar] = useState(false);

  const [hasPasskey, setHasPasskey] = useState(false);
  const [passkeyInput, setPasskeyInput] = useState('');
  const [confirmPasskeyInput, setConfirmPasskeyInput] = useState('');
  const [showPasskeyInput, setShowPasskeyInput] = useState(false);
  const [passkeyError, setPasskeyError] = useState('');
  const [isSubmittingPasskey, setIsSubmittingPasskey] = useState(false);

  useEffect(() => {
    async function loadCurrentName() {
      try {
        const { doc, getDoc } = await import('firebase/firestore');
        const userDocRef = doc(db, 'users', getUserDocId());
        const docSnap = await getDoc(userDocRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data && data.fullName) {
            setNewName(data.fullName);
          }
          if (data && data.avatarSeed) {
            setSelectedAvatarSeed(data.avatarSeed);
          }
          if (data && data.avatarUrl && String(data.avatarUrl).startsWith('http')) {
            setSelectedAvatarUrl(data.avatarUrl);
          }
          if (data && (data.passkeyHash || data.passkey || data.hasPasskey)) {
            setHasPasskey(true);
          }
        }
      } catch (err) {
        console.warn('Error loading name:', err);
      }
    }
    loadCurrentName();
  }, []);

  const handleUpdate = () => {
    WebApp.HapticFeedback.notificationOccurred('success');
    setIsSuccess(true);
    setTimeout(() => {
      setIsSuccess(false);
      setView('MENU');
    }, 2000);
  };

  const handleUpdateName = async () => {
    if (!newName.trim()) {
      setNameError('Name cannot be empty!');
      return;
    }
    setIsSubmittingName(true);
    setNameError('');
    try {
      const { doc, updateDoc } = await import('firebase/firestore');
      const userDocRef = doc(db, 'users', getUserDocId());
      await updateDoc(userDocRef, {
        fullName: newName.trim()
      });
      handleUpdate();
    } catch (err: any) {
      setNameError(err.message || 'Error occurred while updating name.');
    } finally {
      setIsSubmittingName(false);
    }
  };

  const handleUpdateAvatar = async () => {
    setIsSubmittingAvatar(true);
    setAvatarError('');
    try {
      const { doc, updateDoc } = await import('firebase/firestore');
      const userDocRef = doc(db, 'users', getUserDocId());
      const finalUrl = selectedAvatarUrl || buildDiceBearAvatarUrl(avatarStyle, selectedAvatarSeed, AVATAR_BG_COLORS[0]);
      await updateDoc(userDocRef, {
        avatarSeed: selectedAvatarSeed,
        avatarUrl: finalUrl
      });
      if (onAvatarUpdated) {
        onAvatarUpdated(finalUrl, selectedAvatarSeed);
      }
      handleUpdate();
    } catch (err: any) {
      setAvatarError(err.message || 'Error occurred while updating avatar.');
    } finally {
      setIsSubmittingAvatar(false);
    }
  };

  const handleUpdatePasskey = async () => {
    const clean = passkeyInput.trim();
    if (clean.length < 4) {
      setPasskeyError('Passkey must be at least 4 characters.');
      return;
    }
    if (clean !== confirmPasskeyInput.trim()) {
      setPasskeyError('Passkeys do not match.');
      return;
    }
    setIsSubmittingPasskey(true);
    setPasskeyError('');
    try {
      const { doc, updateDoc } = await import('firebase/firestore');
      const uid = getUserDocId();
      const hashed = sha256Pin(clean);
      await updateDoc(doc(db, 'users', uid), {
        passkeyHash: hashed,
        hasPasskey: true,
      });
      try {
        const localProfilesStr = localStorage.getItem('earnova_local_profiles');
        const localProfiles = localProfilesStr ? JSON.parse(localProfilesStr) : {};
        if (localProfiles[uid]) {
          localProfiles[uid] = { ...localProfiles[uid], passkeyHash: hashed, hasPasskey: true };
          localStorage.setItem('earnova_local_profiles', JSON.stringify(localProfiles));
        }
      } catch {}
      setHasPasskey(true);
      setPasskeyInput('');
      setConfirmPasskeyInput('');
      handleUpdate();
    } catch (err: any) {
      setPasskeyError(err.message || 'Error occurred while saving passkey.');
    } finally {
      setIsSubmittingPasskey(false);
    }
  };

  const renderContent = () => {
    if (isSuccess) {
      return (
        <div className="py-12 flex flex-col items-center justify-center space-y-4 p-6">
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-600"
          >
            <CheckCircle2 size={32} />
          </motion.div>
          <div className="text-center">
            <h3 className="text-lg font-black text-gray-900 uppercase italic">Updated Successfully</h3>
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Your security settings have been saved</p>
          </div>
        </div>
      );
    }

    switch (view) {
      case 'PASSWORD':
        return (
          <div className="space-y-4 p-6">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Current Password</label>
              <div className="relative">
                <input 
                  type={showCurrentPassword ? 'text' : 'password'} 
                  placeholder="••••••••" 
                  className="w-full p-4 pr-12 bg-gray-50 rounded-2xl border border-gray-100 focus:border-blue-500 focus:bg-white transition-all text-xs outline-none" 
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowCurrentPassword(!showCurrentPassword);
                    WebApp.HapticFeedback.impactOccurred('light');
                  }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                >
                  {showCurrentPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">New Password</label>
              <div className="relative">
                <input 
                  type={showNewPassword ? 'text' : 'password'} 
                  placeholder="••••••••" 
                  className="w-full p-4 pr-12 bg-gray-50 rounded-2xl border border-gray-100 focus:border-blue-500 focus:bg-white transition-all text-xs outline-none" 
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowNewPassword(!showNewPassword);
                    WebApp.HapticFeedback.impactOccurred('light');
                  }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                >
                  {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <button onClick={handleUpdate} className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-blue-200 active:scale-95 transition-all">
              Update Password
            </button>
          </div>
        );
      case 'PASSKEY':
        return (
          <div className="space-y-4 p-6">
            <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-100 text-[11px] font-semibold text-indigo-900 leading-relaxed">
              {hasPasskey
                ? 'Your account already has a security passkey set. Enter a new one below if you want to replace it.'
                : 'Add a security passkey to protect your account and recover your login password anytime if you forget it.'}
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">
                {hasPasskey ? 'New Passkey' : 'Create Passkey'}
              </label>
              <div className="relative">
                <input
                  type={showPasskeyInput ? 'text' : 'password'}
                  value={passkeyInput}
                  onChange={(e) => {
                    setPasskeyInput(e.target.value);
                    setPasskeyError('');
                  }}
                  placeholder="Min 4 characters"
                  className="w-full p-4 pr-12 bg-gray-50 rounded-2xl border border-gray-100 focus:border-blue-500 focus:bg-white transition-all text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowPasskeyInput(!showPasskeyInput);
                    WebApp.HapticFeedback.impactOccurred('light');
                  }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                >
                  {showPasskeyInput ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Confirm Passkey</label>
              <input
                type={showPasskeyInput ? 'text' : 'password'}
                value={confirmPasskeyInput}
                onChange={(e) => {
                  setConfirmPasskeyInput(e.target.value);
                  setPasskeyError('');
                }}
                placeholder="Re-enter passkey"
                className="w-full p-4 bg-gray-50 rounded-2xl border border-gray-100 focus:border-blue-500 focus:bg-white transition-all text-xs outline-none"
              />
            </div>
            {passkeyError && (
              <p className="text-[10px] font-bold text-red-500 ml-1">{passkeyError}</p>
            )}
            <button
              onClick={handleUpdatePasskey}
              disabled={isSubmittingPasskey}
              className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-blue-200 active:scale-95 transition-all disabled:opacity-50"
            >
              {isSubmittingPasskey ? 'Saving...' : hasPasskey ? 'Update Passkey' : 'Save Passkey'}
            </button>
          </div>
        );
      case 'EMAIL':
        return (
          <div className="space-y-4 p-6">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Current Email</label>
              <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 text-xs font-bold text-gray-400">user@example.com</div>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">New Email Address</label>
              <input type="email" placeholder="example@gmail.com" className="w-full p-4 bg-gray-50 rounded-2xl border border-gray-100 focus:border-blue-500 focus:bg-white transition-all text-xs outline-none" />
            </div>
            <button onClick={handleUpdate} className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-blue-200 active:scale-95 transition-all">
              Update Email
            </button>
          </div>
        );
      case 'PHONE':
        return (
          <div className="space-y-4 p-6">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Current Phone</label>
              <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 text-xs font-bold text-gray-400">+251 92 619 3920</div>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">New Phone Number</label>
              <input type="tel" placeholder="+251 ..." className="w-full p-4 bg-gray-50 rounded-2xl border border-gray-100 focus:border-blue-500 focus:bg-white transition-all text-xs outline-none" />
            </div>
            <button onClick={handleUpdate} className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-blue-200 active:scale-95 transition-all">
              Update Phone
            </button>
          </div>
        );
       case 'NAME':
        return (
          <div className="space-y-4 p-6">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Full Name / ሙሉ ስም</label>
              <input 
                type="text" 
                value={newName} 
                onChange={(e) => setNewName(e.target.value)} 
                placeholder="Enter new full name / ሙሉ ስም ያስገቡ" 
                className="w-full p-4 bg-gray-50 rounded-2xl border border-gray-100 focus:border-blue-500 focus:bg-white transition-all text-xs outline-none" 
              />
            </div>
            {nameError && (
              <p className="text-[10px] font-bold text-red-500 ml-1">{nameError}</p>
            )}
            <button 
              onClick={handleUpdateName} 
              disabled={isSubmittingName}
              className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-blue-200 active:scale-95 transition-all disabled:opacity-50"
            >
              {isSubmittingName ? 'Updating...' : 'Update Name'}
            </button>
          </div>
        );
      case 'AVATAR': {
        const avatarPresets = BASE_AVATAR_SEEDS.map((name, idx) => {
          const seed = avatarBatch === 0 ? `${avatarStyle}-${name}` : `${avatarStyle}-${name}-${avatarBatch}`;
          const bg = AVATAR_BG_COLORS[(idx + avatarBatch) % AVATAR_BG_COLORS.length];
          return {
            seed,
            label: name,
            url: buildDiceBearAvatarUrl(avatarStyle, seed, bg),
          };
        });
        return (
          <div className="space-y-4 p-5">
            {/* Live Preview + Shuffle */}
            <div className="flex items-center justify-between bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-blue-600 shadow-sm bg-blue-50 shrink-0">
                  <img src={selectedAvatarUrl} alt="Selected Avatar" className="w-full h-full object-cover" />
                </div>
                <div>
                  <p className="text-xs font-black text-slate-900 uppercase tracking-tight">Choose Avatar</p>
                  <p className="text-[10px] font-semibold text-slate-500">Pick a style &amp; character</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  WebApp.HapticFeedback.impactOccurred('light');
                  setAvatarBatch((b) => b + 1);
                }}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <Shuffle size={13} />
                More
              </button>
            </div>

            {/* Online Library Style Tabs */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {AVATAR_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setAvatarStyle(st.id);
                    WebApp.HapticFeedback.impactOccurred('light');
                  }}
                  className={cn(
                    "px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider whitespace-nowrap border transition-all",
                    avatarStyle === st.id
                      ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                      : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                  )}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {/* Avatar Grid */}
            <div className="grid grid-cols-4 gap-3 max-h-[250px] overflow-y-auto p-1">
              {avatarPresets.map((p) => {
                const isSelected = selectedAvatarUrl === p.url;
                return (
                  <button
                    key={p.seed}
                    type="button"
                    onClick={() => {
                      setSelectedAvatarSeed(p.seed);
                      setSelectedAvatarUrl(p.url);
                      WebApp.HapticFeedback.impactOccurred('light');
                    }}
                    className={cn(
                      "flex flex-col items-center p-2 rounded-2xl border-2 transition-all active:scale-95 bg-white relative",
                      isSelected ? "border-blue-600 bg-blue-50/60 shadow-sm" : "border-slate-100 hover:border-slate-300"
                    )}
                  >
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-slate-50 border border-slate-200 shadow-sm mb-1.5">
                      <img src={p.url} alt={p.label} className="w-full h-full object-cover" loading="lazy" />
                    </div>
                    <span className="text-[9px] font-bold text-slate-700 truncate max-w-full leading-none">
                      {p.label}
                    </span>
                    {isSelected && (
                      <div className="absolute top-1 right-1 bg-blue-600 text-white p-0.5 rounded-full ring-2 ring-white">
                        <CheckCircle2 size={10} className="stroke-[3]" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            
            {avatarError && (
              <p className="text-[10px] font-bold text-red-500 ml-1">{avatarError}</p>
            )}

            <button 
              type="button"
              onClick={handleUpdateAvatar} 
              disabled={isSubmittingAvatar}
              className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-md active:scale-95 transition-all disabled:opacity-50"
            >
              {isSubmittingAvatar ? 'Saving...' : 'Save Avatar'}
            </button>
          </div>
        );
      }
      case 'ADMIN':
        return <AdminCouncil onBack={() => setView('MENU')} />;
      case 'APP':
        return (
          <div className="space-y-5 p-6">
            <div className="text-center space-y-3">
              <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-3xl flex items-center justify-center mx-auto border border-blue-100 shadow-sm animate-pulse">
                <Download size={28} />
              </div>
              <div>
                <h3 className="text-lg font-black text-gray-900 uppercase italic">Sunshine's Library App</h3>
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mt-1">Install on your home screen</p>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm space-y-3 text-xs leading-relaxed text-gray-600 font-medium">
              <p className="font-bold text-gray-800">
                🚀 Benefits of Sunshine's Library App / ጥቅሞች:
              </p>
              <ul className="list-disc list-inside space-y-1.5 pl-1 text-[11px]">
                <li><span className="font-bold text-gray-700">1-Tap Fast Launch / ቀጥታ መግቢያ:</span> Access your daily book rating tasks instantly from your mobile home screen.</li>
                <li><span className="font-bold text-gray-700">Ultra-Smooth / ፈጣን አጠቃቀም:</span> Reduced lag, faster load times, and native-feeling gesture navigation.</li>
                <li><span className="font-bold text-gray-700">Instant Updates / ቀጥታ መረጃ:</span> Keep track of your task commissions and balances safely.</li>
                <li><span className="font-bold text-gray-700">Optimized Security / አስተማማኝ ዋስትና:</span> Secure protected sessions for reliable book rating execution.</li>
              </ul>
            </div>

            <div className="bg-amber-50 border border-amber-200/50 rounded-2xl p-4 text-[11px] leading-relaxed text-amber-800 space-y-1.5">
              <p className="font-bold flex items-center gap-1.5">
                💡 Quick Installation Guide / መመሪያ:
              </p>
              <p>
                Click the <span className="font-bold">Download App</span> button below. If your browser prompts you to install, accept the installation.
              </p>
              <p>
                If no automated prompt appears, open your browser menu (tap the three dots <span className="font-bold">⋮</span> or share button <span className="font-bold">⎙</span>) and choose <span className="font-bold">"Add to Home Screen"</span>.
              </p>
            </div>

            <button 
              onClick={() => {
                WebApp.HapticFeedback.impactOccurred('medium');
                if (onInstallApp) {
                  onInstallApp();
                }
              }} 
              className="w-full py-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-blue-200 hover:from-blue-500 hover:to-indigo-500 active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              Install App (WebAPK) <Download size={14} />
            </button>
          </div>
        );
      default:
        return (
          <div className="p-6">
            <div className="space-y-3">
              {[
                { id: 'NAME', label: 'Change Name / ስም መቀየር', desc: 'Update display name / ስምዎን ያዘምኑ', icon: User, color: 'text-amber-500', bg: 'bg-amber-100/50' },
                { id: 'AVATAR', label: 'Change Avatar / አቫታር መቀየር', desc: 'Choose a premium profile picture / የመገለጫ ምስል ይምረጡ', icon: Image, color: 'text-indigo-600', bg: 'bg-indigo-50' },
                { id: 'PASSWORD', label: 'Password Settings', desc: 'Secure your login', icon: Lock, color: 'text-blue-500', bg: 'bg-blue-50' },
                { id: 'PASSKEY', label: 'Security Passkey', desc: hasPasskey ? 'Passkey active · Tap to update' : 'Set passkey for password recovery', icon: KeyRound, color: 'text-emerald-600', bg: 'bg-emerald-50' },
                { id: 'EMAIL', label: 'Email Address', desc: 'Manage your primary email', icon: Mail, color: 'text-indigo-500', bg: 'bg-indigo-50' },
                { id: 'PHONE', label: 'Phone Number', desc: 'Registered mobile number', icon: Phone, color: 'text-emerald-500', bg: 'bg-emerald-50' },
                { id: 'APP', label: "Sunshine's Library App / መተግበሪያ", desc: 'Install and download the application / መተግበሪያውን ያውርዱ', icon: Download, color: 'text-blue-600', bg: 'bg-blue-50' },
                { 
                  id: 'ADMIN', 
                  label: 'Admin Council', 
                  desc: 'System management hub', 
                  icon: Shield, 
                  color: 'text-rose-500', 
                  bg: 'bg-rose-50',
                  hidden: !isUserAdmin()
                },
              ].filter(i => !i.hidden).map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setView(item.id as SettingView);
                    WebApp.HapticFeedback.impactOccurred('light');
                  }}
                  className="w-full p-4 bg-white rounded-2xl border border-gray-100 flex items-center justify-between group active:scale-[0.98] transition-transform"
                >
                  <div className="flex items-center gap-4">
                    <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center", item.bg, item.color)}>
                      <item.icon size={20} />
                    </div>
                    <div className="text-left">
                      <p className="text-xs font-black text-gray-900 uppercase italic leading-none">{item.label}</p>
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mt-1">{item.desc}</p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-gray-300 group-hover:text-blue-500 transition-colors" />
                </button>
              ))}
            </div>
          </div>
        );
    }
  };

  return (
    <div className={cn(
      "fixed inset-0 z-[100] flex justify-center",
      view === 'ADMIN' ? "items-stretch p-0" : "items-end sm:items-center p-4"
    )}>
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
        className={cn(
          "relative w-full overflow-hidden flex flex-col",
          view === 'ADMIN'
            ? "h-full max-w-none max-h-none rounded-none shadow-none bg-[#F4F7FB]"
            : "max-w-md rounded-t-[32px] sm:rounded-3xl shadow-2xl max-h-[85vh] bg-gray-50"
        )}
      >
        {view !== 'ADMIN' && (
          <div className="p-6 space-y-6 pt-8 bg-white flex-shrink-0 border-b border-gray-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                {view !== 'MENU' && !isSuccess && (
                  <button onClick={() => setView('MENU')} className="p-2 bg-gray-100 rounded-full text-gray-500 active:scale-90">
                    <ChevronRight size={20} className="rotate-180" />
                  </button>
                )}
                <h2 className="text-2xl font-black italic text-gray-900 tracking-tighter uppercase leading-none">
                  {isSuccess ? 'Success' : view === 'MENU' ? 'Account' : view === 'NAME' ? 'Change Name' : view === 'PASSKEY' ? 'Security Passkey' : view === 'APP' ? "Sunshine's Library App" : view}
                </h2>
              </div>
              <button onClick={onClose} className="p-2 bg-gray-100 rounded-full text-gray-500 active:scale-90 transition-transform">
                <X size={20} />
              </button>
            </div>
          </div>
        )}

        <div className={cn(
          "flex-grow min-h-0",
          view === 'ADMIN' ? "overflow-hidden flex flex-col" : "overflow-y-auto flex-shrink"
        )}>
          {renderContent()}
          {view !== 'ADMIN' && <div className="h-6" />}
        </div>
      </motion.div>
    </div>
  );
}
