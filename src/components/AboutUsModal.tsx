import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Info, Shield, Target, Users } from 'lucide-react';

interface AboutUsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AboutUsModal({ isOpen, onClose }: AboutUsModalProps) {
  if (!isOpen) return null;

  return (
    <AnimatePresence>
       <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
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
          className="relative w-full max-w-lg bg-gray-50 rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl h-[80vh] sm:h-auto"
        >
          <div className="p-6 border-b border-gray-100 bg-white flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600">
                <Info size={20} />
              </div>
              <h3 className="text-lg font-black italic tracking-tighter uppercase leading-none">About EARNOVA</h3>
            </div>
            <button onClick={onClose} className="p-2 bg-gray-50 rounded-xl text-gray-400">
              <X size={20} />
            </button>
          </div>

          <div className="p-6 space-y-6 overflow-y-auto h-[calc(80vh-80px)] no-scrollbar pb-12">
            <div className="bg-white p-6 rounded-[24px] border border-gray-100 shadow-sm text-center">
               <div className="w-16 h-16 bg-blue-600 text-white rounded-[20px] flex items-center justify-center mx-auto mb-4 shadow-xl shadow-blue-200">
                 <Shield size={32} />
               </div>
               <h4 className="text-xl font-black italic tracking-tighter mb-2">EARNOVA GLOBAL</h4>
               <p className="text-xs font-medium text-gray-500 leading-relaxed">
                 Founded on June 28, 2026, EarnOva is a dedicated digital book rating community rewarding members for discovering, reviewing, and rating real books daily.
               </p>
            </div>

            <div className="space-y-4">
               <h5 className="text-[10px] font-black uppercase tracking-widest text-indigo-600">The EARNOVA Ecosystem</h5>
               <div className="grid grid-cols-1 gap-3">
                 <div className="bg-white p-4 rounded-2xl border border-gray-100 flex items-start gap-3">
                   <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center text-blue-600 shrink-0">
                     <Target size={16} />
                   </div>
                   <div>
                     <h6 className="text-[11px] font-black italic uppercase tracking-tight mb-1">Book Rating Rewards</h6>
                     <p className="text-[10px] text-gray-500 font-medium leading-relaxed">Browse real books across 10 specialized JOB levels, submit honest star ratings and feedback tags, and earn instant ETB rewards per rated book.</p>
                   </div>
                 </div>

                 <div className="bg-white p-4 rounded-2xl border border-gray-100 flex items-start gap-3">
                   <div className="w-8 h-8 bg-emerald-50 rounded-lg flex items-center justify-center text-emerald-600 shrink-0">
                     <Users size={16} />
                   </div>
                   <div>
                     <h6 className="text-[11px] font-black italic uppercase tracking-tight mb-1">Direct Invitation Bonus</h6>
                     <p className="text-[10px] text-gray-500 font-medium leading-relaxed">New members receive a +200 ETB welcome bonus. Earn +150 ETB for every direct invited friend plus a 10% gift code whenever they join any Job level (JOB1–JOB10).</p>
                   </div>
                 </div>

                 <div className="bg-white p-4 rounded-2xl border border-gray-100 flex items-start gap-3">
                   <div className="w-8 h-8 bg-amber-50 rounded-lg flex items-center justify-center text-amber-600 shrink-0">
                     <Target size={16} />
                   </div>
                   <div>
                     <h6 className="text-[11px] font-black italic uppercase tracking-tight mb-1">Regular Member Unlock</h6>
                     <p className="text-[10px] text-gray-500 font-medium leading-relaxed">All invitation and 10% job-join gift bonuses remain safely locked while you are on the free Intern tier and unlock automatically when you become a Regular user (Job 1+).</p>
                   </div>
                 </div>
               </div>
            </div>

            <div className="space-y-4">
               <p className="text-[9px] text-gray-400 text-center font-medium">
                 © 2026 EARNOVA GLOBAL. All rights reserved.
               </p>

               <button 
                onClick={onClose}
                className="w-full bg-rose-50 text-rose-600 py-4 rounded-2xl font-black text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all border border-rose-100"
              >
                Exit View
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
