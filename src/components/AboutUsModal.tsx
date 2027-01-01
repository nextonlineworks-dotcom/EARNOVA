import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Info,
  BookOpen,
  Star,
  ShoppingBag,
  Coins,
  Target,
  HeartHandshake,
  ShieldCheck,
  Eye,
  Users,
  CheckCircle2,
} from 'lucide-react';
import aboutBooksBg from '../assets/images/about_books_bg_1798706276642.jpg';

interface AboutUsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CORE_VALUES = [
  {
    title: 'Transparency',
    description:
      'We believe users should clearly understand our services, commission policies, and platform operations.',
  },
  {
    title: 'Honesty',
    description:
      'We encourage genuine reviews, authentic ratings, and responsible participation.',
  },
  {
    title: 'Accessibility',
    description:
      'We aim to make our services convenient and accessible to users from different locations.',
  },
  {
    title: 'Trust',
    description:
      'We are committed to building positive relationships with our users, customers, and marketplace partners.',
  },
  {
    title: 'Innovation',
    description:
      'We continuously seek ways to improve our platform and provide a better digital experience.',
  },
];

const COMMITMENTS = [
  'Providing a user-friendly platform.',
  'Encouraging genuine book ratings and comments.',
  'Explaining commission opportunities and applicable conditions.',
  'Maintaining transparent service policies.',
  'Respecting the terms and policies of supported marketplaces.',
  'Protecting user information and privacy.',
  'Improving our services based on user feedback.',
];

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
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          className="relative w-full max-w-lg bg-gray-50 rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl h-[88vh] sm:h-[85vh] flex flex-col"
        >
          <div className="p-5 sm:p-6 border-b border-gray-100 bg-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600">
                <Info size={20} />
              </div>
              <h3 className="text-lg font-black italic tracking-tighter uppercase leading-none">
                ABOUT US
              </h3>
            </div>
            <button
              onClick={onClose}
              className="p-2 bg-gray-50 rounded-xl text-gray-400 hover:text-gray-600 transition-colors"
              aria-label="Close"
            >
              <X size={20} />
            </button>
          </div>

          <div className="relative flex-1 overflow-hidden">
            {/* Fixed, unscrollable transparent books background */}
            <div className="absolute inset-0 pointer-events-none select-none z-0">
              <img
                src={aboutBooksBg}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center opacity-35"
              />
              <div className="absolute inset-0 bg-white/30" />
            </div>

            <div className="relative z-10 h-full p-5 sm:p-6 space-y-5 overflow-y-auto no-scrollbar pb-10">
              {/* Welcome Card */}
              <div className="bg-white/65 backdrop-blur-[2px] p-6 rounded-[24px] border border-white/80 shadow-sm space-y-3">
                <div className="w-14 h-14 rounded-[18px] overflow-hidden mx-auto shadow-lg shadow-blue-200">
                  <img src="/pwa-192x192.png" alt="Sunshine's Library" className="w-full h-full object-cover" />
                </div>
                <h4 className="text-xl font-black italic tracking-tight text-center text-gray-900">
                  Welcome to Our Platform
                </h4>
                <p className="text-xs font-medium text-gray-800 leading-relaxed">
                  We are an innovative online platform designed to connect readers, book enthusiasts,
                  customers, and international marketplaces in one convenient digital environment.
                </p>
                <p className="text-xs font-medium text-gray-800 leading-relaxed">
                  Our platform makes it easier for people to discover books, share their opinions,
                  participate in book-rating activities, and access online purchasing opportunities.
                </p>
                <p className="text-xs font-medium text-gray-800 leading-relaxed">
                  We also provide users with opportunities to earn commissions through eligible
                  platform activities and qualifying purchases.
                </p>
              </div>

            {/* What We Do */}
            <div className="space-y-3">
              <h5 className="text-[10px] font-black uppercase tracking-widest text-indigo-600 px-1">
                What We Do
              </h5>

              <div className="bg-white/65 backdrop-blur-[2px] p-4 rounded-2xl border border-gray-100 flex items-start gap-3">
                <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center text-blue-600 shrink-0 mt-0.5">
                  <BookOpen size={16} />
                </div>
                <div className="space-y-1">
                  <h6 className="text-xs font-black tracking-tight text-gray-900">
                    1. Discover Books
                  </h6>
                  <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                    Explore a variety of books available through international online marketplaces,
                    including Alibaba and other supported marketplaces. Our platform helps users
                    discover books and access relevant information before making purchasing
                    decisions.
                  </p>
                </div>
              </div>

              <div className="bg-white/65 backdrop-blur-[2px] p-4 rounded-2xl border border-gray-100 flex items-start gap-3">
                <div className="w-8 h-8 bg-amber-50 rounded-lg flex items-center justify-center text-amber-600 shrink-0 mt-0.5">
                  <Star size={16} />
                </div>
                <div className="space-y-1">
                  <h6 className="text-xs font-black tracking-tight text-gray-900">
                    2. Rate and Review Books
                  </h6>
                  <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                    Users can participate in book-rating activities by giving ratings and writing
                    comments about available books.
                  </p>
                  <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                    We encourage genuine feedback, honest opinions, and meaningful comments that
                    help other customers understand different books and make informed decisions.
                  </p>
                </div>
              </div>

              <div className="bg-white/65 backdrop-blur-[2px] p-4 rounded-2xl border border-gray-100 flex items-start gap-3">
                <div className="w-8 h-8 bg-indigo-50 rounded-lg flex items-center justify-center text-indigo-600 shrink-0 mt-0.5">
                  <ShoppingBag size={16} />
                </div>
                <div className="space-y-1">
                  <h6 className="text-xs font-black tracking-tight text-gray-900">
                    3. Online Book Purchasing
                  </h6>
                  <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                    Our platform provides convenient access to books listed on supported
                    international marketplaces.
                  </p>
                  <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                    Users can explore available books and proceed to purchase through links directly
                    connected to the original marketplaces and sellers.
                  </p>
                </div>
              </div>

              <div className="bg-white/65 backdrop-blur-[2px] p-4 rounded-2xl border border-gray-100 flex items-start gap-3">
                <div className="w-8 h-8 bg-emerald-50 rounded-lg flex items-center justify-center text-emerald-600 shrink-0 mt-0.5">
                  <Coins size={16} />
                </div>
                <div className="space-y-2">
                  <h6 className="text-xs font-black tracking-tight text-gray-900">
                    4. Earn Commissions
                  </h6>
                  <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                    We provide users with opportunities to earn commissions through two main
                    activities:
                  </p>

                  <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-3 space-y-1">
                    <p className="text-[11px] font-bold text-emerald-800">
                      Book Rating and Commenting
                    </p>
                    <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                      Users can earn commissions by completing eligible book-rating and commenting
                      activities on our platform. Meaningful participation and genuine feedback are
                      important parts of our community.
                    </p>
                  </div>

                  <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-3 space-y-1">
                    <p className="text-[11px] font-bold text-emerald-800">Online Purchases</p>
                    <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                      Users can also generate commissions through qualifying purchases made through
                      our supported marketplace links, subject to applicable affiliate arrangements
                      and commission terms.
                    </p>
                  </div>

                  <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                    Our commission system is designed to reward eligible participation and create
                    additional earning opportunities for our users.
                  </p>
                </div>
              </div>
            </div>

            {/* Our Mission */}
            <div className="bg-white/65 backdrop-blur-[2px] p-5 rounded-2xl border border-gray-100 space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center text-blue-600 shrink-0">
                  <Target size={16} />
                </div>
                <h5 className="text-xs font-black uppercase tracking-wider text-gray-900">
                  Our Mission
                </h5>
              </div>
              <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                Our mission is to build a convenient and trusted online platform where people can
                discover books, share valuable opinions, participate in digital activities, and
                access international shopping opportunities.
              </p>
              <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                We aim to make online book discovery and shopping more accessible while creating
                opportunities for users to benefit from their participation.
              </p>
            </div>

            {/* Our Core Values */}
            <div className="bg-white/65 backdrop-blur-[2px] p-5 rounded-2xl border border-gray-100 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-indigo-50 rounded-lg flex items-center justify-center text-indigo-600 shrink-0">
                  <ShieldCheck size={16} />
                </div>
                <h5 className="text-xs font-black uppercase tracking-wider text-gray-900">
                  Our Core Values
                </h5>
              </div>
              <div className="space-y-2.5">
                {CORE_VALUES.map((value) => (
                  <div
                    key={value.title}
                    className="p-3 rounded-xl bg-white/55 border border-white/80"
                  >
                    <p className="text-[11px] text-gray-700 font-medium leading-relaxed">
                      <span className="font-bold text-gray-900">{value.title}:</span>{' '}
                      {value.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Our Commitment to Users */}
            <div className="bg-white/65 backdrop-blur-[2px] p-5 rounded-2xl border border-gray-100 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-rose-50 rounded-lg flex items-center justify-center text-rose-600 shrink-0">
                  <HeartHandshake size={16} />
                </div>
                <h5 className="text-xs font-black uppercase tracking-wider text-gray-900">
                  Our Commitment to Users
                </h5>
              </div>
              <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                We are committed to:
              </p>
              <ul className="space-y-2">
                {COMMITMENTS.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-[11px] text-gray-700 font-medium leading-relaxed">
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Our Vision */}
            <div className="bg-white/65 backdrop-blur-[2px] p-5 rounded-2xl border border-gray-100 space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-purple-50 rounded-lg flex items-center justify-center text-purple-600 shrink-0">
                  <Eye size={16} />
                </div>
                <h5 className="text-xs font-black uppercase tracking-wider text-gray-900">
                  Our Vision
                </h5>
              </div>
              <p className="text-[11px] text-gray-800 font-medium leading-relaxed">
                Our vision is to become a trusted international platform for book discovery, book
                reviews, and online shopping, connecting people with global marketplaces while
                creating meaningful opportunities for users around the world.
              </p>
            </div>

            {/* Join Our Community */}
            <div className="bg-indigo-50/70 p-5 rounded-2xl border border-indigo-100 space-y-2 text-center">
              <div className="w-10 h-10 bg-indigo-600 text-white rounded-xl flex items-center justify-center mx-auto shadow-md shadow-indigo-200">
                <Users size={18} />
              </div>
              <h5 className="text-xs font-black uppercase tracking-wider text-indigo-900">
                Join Our Community
              </h5>
              <p className="text-[11px] text-gray-700 font-medium leading-relaxed">
                Whether you enjoy discovering books, sharing your opinions, or exploring
                international shopping opportunities, our platform welcomes you.
              </p>
              <p className="text-[11px] text-gray-700 font-medium leading-relaxed">
                Become part of our growing community and discover new ways to participate in the
                digital marketplace.
              </p>
              <p className="text-[11px] font-bold text-indigo-700 pt-1">
                Thank you for choosing our platform. We appreciate your trust and participation!
              </p>
            </div>

            <button
              onClick={onClose}
              className="w-full bg-rose-50/90 backdrop-blur-[2px] text-rose-700 py-4 rounded-2xl font-black text-xs uppercase tracking-[0.2em] flex items-center justify-center gap-2 active:scale-[0.98] transition-all border border-rose-200"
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
