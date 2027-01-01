import { motion } from 'motion/react';
import { X, Users, TrendingUp, UserCircle2, AlertTriangle } from 'lucide-react';
import { useState, useEffect } from 'react';
import WebApp from '@twa-dev/sdk';
import { db, getUserDocId } from '../lib/firebase';
import { getInviteStateForPhone } from '../utils/inviteStorage';
import { isRegularUserLevel, normalizeInvitePhone, getPhoneTail } from '../utils/inviteGiftCodeEngine';

interface TeamModalProps {
  onClose: () => void;
  onInvite?: () => void;
  t: any;
}

interface TeamMember {
  id: string;
  name: string;
  date: string;
  rawLevel: string;
  amountReceived: number;
  isCredited: boolean;
}

export function TeamModal({ onClose, onInvite, t }: TeamModalProps) {
  const [regularMembers, setRegularMembers] = useState<TeamMember[]>([]);
  const [totalReceived, setTotalReceived] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function fetchDirectReferrals() {
      try {
        const { collection, getDocs, query, where, limit } = await import('firebase/firestore');
        const currentPhone = getUserDocId();
        if (!currentPhone) {
          if (isMounted) setIsLoading(false);
          return;
        }

        const inviteState = getInviteStateForPhone(currentPhone);
        const claimedByNorm = new Map<string, { total: number; credited: number; name: string; date: string; hasAny: boolean }>();
        for (const r of inviteState.claimedRewards || []) {
          const normKey = normalizeInvitePhone(r.inviteePhoneKey);
          const tailKey = getPhoneTail(r.inviteePhoneKey);
          const key = normKey || tailKey;
          if (!key) continue;
          const prev = claimedByNorm.get(key) || {
            total: 0,
            credited: 0,
            name: r.inviteeName || 'Member',
            date: r.createdAt ? String(r.createdAt).split('T')[0] : 'Active',
            hasAny: true,
          };
          const amt = Math.max(0, Number(r.amount) || 0);
          prev.total += amt;
          if (r.status === 'credited') prev.credited += amt;
          claimedByNorm.set(key, prev);
        }

        const phoneWithZero = currentPhone.startsWith('0') ? currentPhone : '0' + currentPhone;
        const phoneWithoutZero = currentPhone.startsWith('0') ? currentPhone.slice(1) : currentPhone;
        const inviterKeys = Array.from(
          new Set([
            currentPhone,
            phoneWithZero,
            phoneWithoutZero,
            `+251${phoneWithoutZero}`,
            `251${phoneWithoutZero}`,
          ].filter(Boolean))
        );

        const q1 = query(
          collection(db, 'users'),
          where('invitedBy', 'in', inviterKeys),
          limit(1000)
        );
        const q1Snap = await getDocs(q1);
        const members: TeamMember[] = [];
        const seenKeys = new Set<string>();

        q1Snap.forEach((snap) => {
          const data = snap.data();
          const isGuest = snap.id.startsWith('guest_') || (data.phoneNumber || '').startsWith('guest_');
          if (data.status === 'inactive' || isGuest) return;

          const lvl = String(data.currentLevel || 'INTERN').toUpperCase();
          if (!isRegularUserLevel(lvl)) return;

          const memberNorm = normalizeInvitePhone(data.phoneNumber || snap.id);
          const memberTail = getPhoneTail(data.phoneNumber || snap.id);
          const match = (memberNorm && claimedByNorm.get(memberNorm)) || (memberTail && claimedByNorm.get(memberTail));
          if (memberNorm) seenKeys.add(memberNorm);
          if (memberTail) seenKeys.add(memberTail);

          let displayName = data.fullName || data.phoneNumber || snap.id || 'Member';
          if (/^\d+$/.test(displayName) && displayName.length >= 8) {
            displayName = displayName.slice(0, 4) + '***' + displayName.slice(-3);
          }
          const rawDate = data.createdAt ? String(data.createdAt).split('T')[0] : 'Active';

          members.push({
            id: snap.id,
            name: displayName,
            date: rawDate,
            rawLevel: lvl,
            amountReceived: match ? match.credited : 0,
            isCredited: Boolean(match && match.credited > 0),
          });
        });

        // Include any regular-user bonus claims from redeemed 12% gift codes not matched by invitedBy
        for (const [key, entry] of claimedByNorm.entries()) {
          if (seenKeys.has(key)) continue;
          const tail = key.slice(-4);
          members.push({
            id: `gift_${key}`,
            name: entry.name || `Member •••${tail}`,
            date: entry.date,
            rawLevel: 'REGULAR',
            amountReceived: entry.credited,
            isCredited: entry.credited > 0,
          });
        }

        const totalAmt = members.reduce((sum, m) => sum + m.amountReceived, 0);
        const fallbackReceived = Number(inviteState.creditedInviteEarnings) || 0;

        if (isMounted) {
          setRegularMembers(members);
          setTotalReceived(Math.max(totalAmt, fallbackReceived));
          setIsLoading(false);
        }
      } catch (err: any) {
        if (isMounted) {
          setIsLoading(false);
          setErrorMsg(err?.message || String(err));
        }
      }
    }

    fetchDirectReferrals();
    return () => {
      isMounted = false;
    };
  }, []);

  const totalRegular = regularMembers.length;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4">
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
        className="relative bg-gray-50 w-full max-w-md rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
      >
        <div className="p-6 space-y-5 pt-8 flex-shrink-0 bg-white">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-black italic text-gray-900 tracking-tighter uppercase leading-none">
                {t('income_team_size')}
              </h2>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mt-1">
                Regular users only · 12% bonus received
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 bg-gray-100 rounded-full text-gray-500 active:scale-90 transition-transform cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-blue-50/70 p-3.5 rounded-2xl flex flex-col items-center justify-center text-center border border-blue-100">
              <span className="text-2xl font-black italic leading-none text-blue-600 tabular-nums">{totalRegular}</span>
              <span className="text-[9px] font-black uppercase text-gray-500 mt-1 tracking-wider">Regular Users</span>
            </div>
            <div className="bg-emerald-50/70 p-3.5 rounded-2xl flex flex-col items-center justify-center text-center border border-emerald-100">
              <span className="text-xl font-black italic leading-none text-emerald-600 tabular-nums">
                ETB {totalReceived.toLocaleString(undefined, { maximumFractionDigits: 2 })}
              </span>
              <span className="text-[9px] font-black uppercase text-gray-500 mt-1 tracking-wider">Amount Received</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onInvite?.();
              try { WebApp.HapticFeedback.impactOccurred('medium'); } catch {}
            }}
            className="w-full bg-gradient-to-r from-blue-600 to-indigo-700 text-white py-4 rounded-2xl font-black text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-3 shadow-xl active:scale-[0.98] transition-all cursor-pointer"
          >
            <TrendingUp size={18} />
            {t('btn_invite')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-10">
          {isLoading ? (
            <div className="py-20 text-center space-y-3">
              <div className="w-8 h-8 border-4 border-blue-600/30 border-t-blue-600 rounded-full animate-spin mx-auto" />
              <p className="text-[9px] font-black uppercase text-gray-400 tracking-widest">Loading regular users...</p>
            </div>
          ) : errorMsg ? (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-center space-y-3 shadow-sm my-4">
              <div className="w-12 h-12 bg-rose-100 rounded-full flex items-center justify-center text-rose-600 mx-auto">
                <AlertTriangle size={24} />
              </div>
              <h3 className="text-sm font-black text-rose-800 uppercase tracking-tight">Error Fetching Team</h3>
              <p className="text-[10px] leading-relaxed text-rose-700 font-medium font-mono">{errorMsg}</p>
            </div>
          ) : regularMembers.length > 0 ? (
            regularMembers.map((member, i) => (
              <motion.div
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.04 }}
                key={member.id}
                className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-emerald-50 rounded-full flex items-center justify-center text-emerald-600 shrink-0">
                    <UserCircle2 size={24} />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-black text-gray-900 leading-none truncate">{member.name}</h4>
                    <p className="text-[9px] font-bold text-gray-400 mt-1">{member.rawLevel} · {member.date}</p>
                  </div>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <p className="text-xs font-black text-emerald-600 tabular-nums leading-none">
                    +ETB {member.amountReceived.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                  </p>
                  <p className="text-[8px] font-black uppercase text-gray-400 mt-1 tracking-tight leading-none">
                    {member.isCredited ? 'Received' : 'Pending Code'}
                  </p>
                </div>
              </motion.div>
            ))
          ) : (
            <div className="py-20 text-center space-y-4">
              <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center text-gray-300 mx-auto">
                <Users size={32} />
              </div>
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">No regular users yet</p>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
