import React, { useId, useState } from 'react';
import type { MainTab } from '../types';

import imgTotalUnit from '../assets/images/kpi_total_unit_3d_1796924133931.jpg';
import imgTersedia from '../assets/images/kpi_tersedia_3d_1796924133250.jpg';
import imgDisewa from '../assets/images/kpi_disewa_3d_1796924125358.jpg';
import imgMaintenance from '../assets/images/kpi_maintenance_3d_1796924126822.jpg';
import imgHilang from '../assets/images/kpi_hilang_3d_1796924125646.jpg';

const cleanSvgId = (raw: string) => raw.replace(/[^a-zA-Z0-9_-]/g, '');

export type KpiArtworkVariant = 'total' | 'tersedia' | 'disewa' | 'maintenance' | 'hilang';

const ARTWORK_MAP: Record<
  KpiArtworkVariant,
  { src: string; alt: string; fallbackAccent: string }
> = {
  total: {
    src: imgTotalUnit,
    alt: 'Ilustrasi 3D Total Unit Freezer',
    fallbackAccent: 'from-cyan-400/30 to-indigo-500/30',
  },
  tersedia: {
    src: imgTersedia,
    alt: 'Ilustrasi 3D Unit Freezer Tersedia',
    fallbackAccent: 'from-emerald-400/30 to-teal-500/30',
  },
  disewa: {
    src: imgDisewa,
    alt: 'Ilustrasi 3D Unit Freezer Sedang Disewa',
    fallbackAccent: 'from-sky-400/30 to-blue-600/30',
  },
  maintenance: {
    src: imgMaintenance,
    alt: 'Ilustrasi 3D Unit Freezer Maintenance',
    fallbackAccent: 'from-amber-400/30 to-orange-500/30',
  },
  hilang: {
    src: imgHilang,
    alt: 'Ilustrasi 3D Peringatan Unit Hilang',
    fallbackAccent: 'from-rose-400/30 to-red-600/30',
  },
};

export const Kpi3DArtwork: React.FC<{
  variant: KpiArtworkVariant;
  className?: string;
}> = ({ variant, className = 'w-20 h-20 sm:w-24 sm:h-24' }) => {
  const [failed, setFailed] = useState(false);
  const item = ARTWORK_MAP[variant];

  if (failed) {
    return (
      <div
        className={`${className} rounded-2xl bg-gradient-to-br ${item.fallbackAccent} border border-white/15 flex items-center justify-center shrink-0`}
        aria-hidden="true"
      >
        <div className="w-8 h-8 rounded-xl bg-white/15" />
      </div>
    );
  }

  return (
    <div className={`${className} relative shrink-0 select-none pointer-events-none`}>
      <img
        src={item.src}
        alt={item.alt}
        referrerPolicy="no-referrer"
        loading="eager"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain scale-110 [mask-image:radial-gradient(closest-side,black_68%,transparent_100%)] [-webkit-mask-image:radial-gradient(closest-side,black_68%,transparent_100%)] drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
      />
    </div>
  );
};

export const UtilizationRing3D: React.FC<{ percent: number }> = ({ percent }) => {
  const uid = cleanSvgId(useId());
  const gradId = `utilRingGrad-${uid}`;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 13;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;

  return (
    <div className="inline-flex items-center gap-2 rounded-full bg-[#0E1B36]/90 border border-cyan-400/35 pl-1 pr-3 py-1 shadow-[0_0_20px_rgba(34,211,238,0.22)]">
      <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 36 36" className="w-8 h-8 -rotate-90 drop-shadow-[0_0_8px_rgba(56,189,248,0.65)]">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#67E8F9" />
              <stop offset="55%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <circle
            cx="18"
            cy="18"
            r={r}
            fill="none"
            stroke="rgba(148,163,184,0.22)"
            strokeWidth="4.2"
          />
          <circle
            cx="18"
            cy="18"
            r={r}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="transition-all duration-500"
          />
        </svg>
      </div>
      <span className="text-xs font-semibold text-sky-50 tabular-nums whitespace-nowrap">
        Utilisasi {clamped}%
      </span>
    </div>
  );
};

export const IconTxActive3D: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => {
  const uid = cleanSvgId(useId());
  const arrowId = `txBlueArrow-${uid}`;
  const paperId = `txReceiptPaper-${uid}`;
  return (
    <svg viewBox="0 0 48 48" className={`${className} shrink-0 drop-shadow-[0_6px_14px_rgba(56,189,248,0.35)]`} aria-hidden="true">
      <defs>
        <linearGradient id={arrowId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#93C5FD" />
          <stop offset="50%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={paperId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
      </defs>
      <path
        d="M11 23C11 15.8 16.8 10 24 10H29V6.5L37.5 13.5L29 20.5V16.5H24C20.2 16.5 17.5 19.2 17.5 23V24.5H11V23Z"
        fill={`url(#${arrowId})`}
      />
      <path
        d="M19 36H15V39.5L6.5 32.5L15 25.5V29.5H19V36Z"
        fill={`url(#${arrowId})`}
      />
      <path
        d="M21 20C21 18.3 22.3 17 24 17H37C38.7 17 40 18.3 40 20V38.5L36.8 36.2L33.6 38.5L30.5 36.2L27.3 38.5L24.2 36.2L21 38.5V20Z"
        fill={`url(#${paperId})`}
      />
      <rect x="24.5" y="21.5" width="12" height="2.4" rx="1.2" fill="#3B82F6" />
      <rect x="24.5" y="26.2" width="9.5" height="2.2" rx="1.1" fill="#64748B" />
      <rect x="24.5" y="30.5" width="7" height="2.2" rx="1.1" fill="#94A3B8" />
    </svg>
  );
};

export const IconTxDone3D: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => {
  const uid = cleanSvgId(useId());
  const ribbonId = `medalRibbon-${uid}`;
  const outerId = `medalOuter-${uid}`;
  const innerId = `medalInner-${uid}`;
  return (
    <svg viewBox="0 0 48 48" className={`${className} shrink-0 drop-shadow-[0_6px_14px_rgba(16,185,129,0.4)]`} aria-hidden="true">
      <defs>
        <linearGradient id={ribbonId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
        <linearGradient id={outerId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6EE7B7" />
          <stop offset="45%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
        <linearGradient id={innerId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A7F3D0" />
          <stop offset="100%" stopColor="#16A34A" />
        </linearGradient>
      </defs>
      <path d="M16 28L12.5 42L19 38.5L22.5 42.5L24 31Z" fill={`url(#${ribbonId})`} />
      <path d="M32 28L35.5 42L29 38.5L25.5 42.5L24 31Z" fill={`url(#${ribbonId})`} />
      <circle cx="24" cy="20" r="14.5" fill={`url(#${outerId})`} />
      <circle cx="24" cy="20" r="10.8" fill={`url(#${innerId})`} stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" />
      <path
        d="M18.2 20.2L22.2 24.1L30.2 15.8"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const IconOmzetInvoice3D: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => {
  const uid = cleanSvgId(useId());
  const docId = `violetDoc-${uid}`;
  const coinId = `goldCoin-${uid}`;
  const trendId = `trendUp-${uid}`;
  return (
    <svg viewBox="0 0 48 48" className={`${className} shrink-0 drop-shadow-[0_6px_14px_rgba(139,92,246,0.4)]`} aria-hidden="true">
      <defs>
        <linearGradient id={docId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#DDD6FE" />
          <stop offset="50%" stopColor="#A78BFA" />
          <stop offset="100%" stopColor="#6D28D9" />
        </linearGradient>
        <linearGradient id={coinId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#CA8A04" />
        </linearGradient>
        <linearGradient id={trendId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#F97316" />
        </linearGradient>
      </defs>
      <rect x="7" y="6" width="23" height="31" rx="4.5" fill={`url(#${docId})`} />
      <rect x="11" y="11" width="10" height="2.4" rx="1.2" fill="rgba(255,255,255,0.85)" />
      <rect x="11" y="16" width="14" height="2.2" rx="1.1" fill="rgba(255,255,255,0.65)" />
      <rect x="11" y="21" width="12" height="2.2" rx="1.1" fill="rgba(255,255,255,0.65)" />
      <rect x="11" y="26" width="9" height="2.2" rx="1.1" fill="rgba(255,255,255,0.55)" />
      <path
        d="M21 22L28 15.5L32 19L38 12"
        fill="none"
        stroke={`url(#${trendId})`}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M33.5 11.5H39V17" fill="none" stroke="#FDE047" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <ellipse cx="33.5" cy="36.5" rx="8" ry="3.5" fill="#B45309" />
      <ellipse cx="33.5" cy="34.5" rx="8" ry="3.5" fill={`url(#${coinId})`} />
      <ellipse cx="33.5" cy="30.5" rx="8" ry="3.5" fill="#D97706" />
      <ellipse cx="33.5" cy="28.7" rx="8" ry="3.5" fill={`url(#${coinId})`} />
      <ellipse cx="26.5" cy="38.5" rx="6.2" ry="2.8" fill="#B45309" />
      <ellipse cx="26.5" cy="36.8" rx="6.2" ry="2.8" fill={`url(#${coinId})`} />
    </svg>
  );
};

export const IconWalletCash3D: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => {
  const uid = cleanSvgId(useId());
  const billId = `cashBill-${uid}`;
  const walletId = `walletBody-${uid}`;
  const coinId = `coinShine-${uid}`;
  return (
    <svg viewBox="0 0 48 48" className={`${className} shrink-0 drop-shadow-[0_6px_14px_rgba(34,211,238,0.4)]`} aria-hidden="true">
      <defs>
        <linearGradient id={billId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#86EFAC" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id={walletId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="50%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <linearGradient id={coinId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#EAB308" />
        </linearGradient>
      </defs>
      <rect x="11" y="7" width="18" height="12" rx="2.5" transform="rotate(-12 11 7)" fill={`url(#${billId})`} />
      <rect x="17" y="8" width="17" height="12" rx="2.5" transform="rotate(8 17 8)" fill="#34D399" />
      <rect x="6" y="16" width="27" height="21" rx="5.5" fill={`url(#${walletId})`} />
      <rect x="23" y="23" width="11" height="7" rx="3.5" fill="#E0F2FE" />
      <circle cx="26.5" cy="26.5" r="1.8" fill="#0284C7" />
      <circle cx="11.5" cy="36" r="5.2" fill={`url(#${coinId})`} stroke="#CA8A04" strokeWidth="1" />
      <rect x="29" y="34" width="3.5" height="7" rx="1.2" fill="#38BDF8" />
      <rect x="34" y="30" width="3.5" height="11" rx="1.2" fill="#22D3EE" />
      <rect x="39" y="25" width="3.5" height="16" rx="1.2" fill="#34D399" />
      <path d="M29 31L35 25.5L41 20" fill="none" stroke="#6EE7B7" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
};

export const NavIcon3D: React.FC<{ tabId: MainTab; active: boolean; className?: string }> = ({
  tabId,
  active,
  className = 'w-6 h-6',
}) => {
  // Unique per-instance SVG IDs prevent display:none desktop sidebar defs from hiding mobile bottom-bar fills
  const uid = cleanSvgId(useId());
  const gradMain = `navMain-${tabId}-${uid}`;
  const gradTop = `navTop-${tabId}-${uid}`;
  const gradSide = `navSide-${tabId}-${uid}`;

  const mainStart = active ? '#CFFAFE' : '#E2E8F0';
  const mainMid = active ? '#38BDF8' : '#94A3B8';
  const mainEnd = active ? '#0284C7' : '#475569';

  const topStart = active ? '#ECFEFF' : '#F1F5F9';
  const topEnd = active ? '#67E8F9' : '#CBD5E1';

  const sideStart = active ? '#0EA5E9' : '#64748B';
  const sideEnd = active ? '#0369A1' : '#334155';

  return (
    <svg
      viewBox="0 0 28 28"
      className={`${className} shrink-0 transition-transform duration-200 ${
        active
          ? 'scale-110 drop-shadow-[0_0_10px_rgba(34,211,238,0.75)]'
          : 'drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]'
      }`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradMain} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={mainStart} />
          <stop offset="48%" stopColor={mainMid} />
          <stop offset="100%" stopColor={mainEnd} />
        </linearGradient>
        <linearGradient id={gradTop} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={topStart} />
          <stop offset="100%" stopColor={topEnd} />
        </linearGradient>
        <linearGradient id={gradSide} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={sideStart} />
          <stop offset="100%" stopColor={sideEnd} />
        </linearGradient>
      </defs>

      {tabId === 'dashboard' && (
        <>
          {/* 3D depth base shadows */}
          <rect x="3.5" y="4.8" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradSide})`} />
          <rect x="15.3" y="4.8" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradSide})`} />
          <rect x="3.5" y="16.4" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradSide})`} />
          <rect x="15.3" y="16.4" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradSide})`} />
          {/* Glossy 3D top faces */}
          <rect x="3.5" y="3.2" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradMain})`} stroke="rgba(255,255,255,0.42)" strokeWidth="0.6" />
          <rect x="15.3" y="3.2" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradMain})`} stroke="rgba(255,255,255,0.35)" strokeWidth="0.6" />
          <rect x="3.5" y="14.8" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradMain})`} stroke="rgba(255,255,255,0.35)" strokeWidth="0.6" />
          <rect x="15.3" y="14.8" width="9.2" height="9.2" rx="2.7" fill={`url(#${gradMain})`} stroke="rgba(255,255,255,0.42)" strokeWidth="0.6" />
          {/* Specular highlights */}
          <rect x="5" y="4.5" width="4.8" height="1.5" rx="0.75" fill="#FFFFFF" opacity={active ? 0.65 : 0.4} />
          <rect x="16.8" y="4.5" width="4.8" height="1.5" rx="0.75" fill="#FFFFFF" opacity={active ? 0.55 : 0.35} />
          <rect x="5" y="16.1" width="4.8" height="1.5" rx="0.75" fill="#FFFFFF" opacity={active ? 0.55 : 0.35} />
          <rect x="16.8" y="16.1" width="4.8" height="1.5" rx="0.75" fill="#FFFFFF" opacity={active ? 0.65 : 0.4} />
        </>
      )}

      {tabId === 'units' && (
        <>
          {/* 3D Chest Freezer Base Feet */}
          <rect x="6" y="22.8" width="3.2" height="2" rx="0.8" fill={`url(#${gradSide})`} />
          <rect x="18.8" y="22.8" width="3.2" height="2" rx="0.8" fill={`url(#${gradSide})`} />
          {/* 3D Freezer Main Cabinet */}
          <rect x="4" y="11.2" width="20" height="12.2" rx="2.6" fill={`url(#${gradMain})`} stroke="rgba(255,255,255,0.32)" strokeWidth="0.6" />
          {/* 3D Freezer Top Lid */}
          <rect x="3.2" y="5.2" width="21.6" height="5.4" rx="2.1" fill={`url(#${gradTop})`} stroke="rgba(255,255,255,0.55)" strokeWidth="0.6" />
          {/* Specular Lid Rim */}
          <rect x="5.2" y="6.4" width="10" height="1.4" rx="0.7" fill="#FFFFFF" opacity={active ? 0.7 : 0.45} />
          {/* Engraved Freezer Handle & Vent Grille */}
          <rect x="10.8" y="13.4" width="6.4" height="2.2" rx="1.1" fill="#071024" opacity="0.65" />
          <rect x="11.4" y="13.8" width="5.2" height="0.8" rx="0.4" fill="#FFFFFF" opacity="0.35" />
          <rect x="6.5" y="18.8" width="4.2" height="1.2" rx="0.6" fill="#071024" opacity="0.45" />
          <rect x="6.5" y="20.6" width="4.2" height="1.2" rx="0.6" fill="#071024" opacity="0.45" />
        </>
      )}

      {tabId === 'customers' && (
        <>
          {/* Secondary 3D Person (Back Right) */}
          <circle cx="19.5" cy="9.8" r="3.4" fill={`url(#${gradSide})`} stroke="rgba(255,255,255,0.28)" strokeWidth="0.5" />
          <path
            d="M15.8 22.8C16.2 18.2 18.2 15.8 20.6 15.8C23.1 15.8 24.8 18 25 22.8H15.8Z"
            fill={`url(#${gradSide})`}
          />
          {/* Primary 3D Person (Front Left) */}
          <circle cx="11.2" cy="9.2" r="4.5" fill={`url(#${gradMain})`} stroke="rgba(255,255,255,0.45)" strokeWidth="0.6" />
          <ellipse cx="9.8" cy="7.6" rx="1.4" ry="0.9" fill="#FFFFFF" opacity={active ? 0.65 : 0.4} />
          <path
            d="M3.2 23.2C3.2 17.8 6.8 15 11.2 15C15.6 15 19.2 17.8 19.2 23.2C19.2 23.9 18.7 24.4 18 24.4H4.4C3.7 24.4 3.2 23.9 3.2 23.2Z"
            fill={`url(#${gradMain})`}
            stroke="rgba(255,255,255,0.38)"
            strokeWidth="0.6"
          />
          <path d="M7.2 17.4C8.4 16.5 10 16.2 11.8 16.4" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity={active ? 0.55 : 0.3} fill="none" />
        </>
      )}

      {tabId === 'quotations' && (
        <>
          {/* 3D Document Body */}
          <path
            d="M6.2 4.5C6.2 3.3 7.1 2.4 8.3 2.4H16.6L22.2 8V23.5C22.2 24.7 21.3 25.6 20.1 25.6H8.3C7.1 25.6 6.2 24.7 6.2 23.5V4.5Z"
            fill={`url(#${gradMain})`}
            stroke="rgba(255,255,255,0.4)"
            strokeWidth="0.6"
          />
          {/* Folded Corner */}
          <path d="M16.5 2.4V7.2C16.5 7.8 17 8.3 17.6 8.3H22.2L16.5 2.4Z" fill={`url(#${gradTop})`} />
          {/* Specular Top Edge */}
          <rect x="8.2" y="4.2" width="6" height="1.2" rx="0.6" fill="#FFFFFF" opacity={active ? 0.6 : 0.35} />
          {/* Lines */}
          <rect x="9.5" y="11.6" width="9.2" height="2.1" rx="1.05" fill="#071024" opacity="0.58" />
          <rect x="9.5" y="15.6" width="7.2" height="2.1" rx="1.05" fill="#071024" opacity="0.52" />
          <rect x="9.5" y="19.6" width="5.2" height="2.1" rx="1.05" fill="#071024" opacity="0.45" />
        </>
      )}

      {tabId === 'transactions' && (
        <>
          <path
            d="M5.8 4.4C5.8 3.3 6.7 2.4 7.8 2.4H20.2C21.3 2.4 22.2 3.3 22.2 4.4V25.2L19.1 23L16.5 25.2L14 23L11.5 25.2L8.9 23L5.8 25.2V4.4Z"
            fill={`url(#${gradMain})`}
            stroke="rgba(255,255,255,0.42)"
            strokeWidth="0.6"
          />
          <rect x="8" y="4.2" width="12" height="1.4" rx="0.7" fill="#FFFFFF" opacity={active ? 0.55 : 0.35} />
          <text
            x="14"
            y="17.2"
            textAnchor="middle"
            fontSize="9"
            fontWeight="800"
            fill="#071024"
            opacity="0.78"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            Rp
          </text>
        </>
      )}

      {tabId === 'reports' && (
        <>
          {/* 3D Base Line */}
          <rect x="3.5" y="23.2" width="21" height="2" rx="1" fill={`url(#${gradSide})`} />
          {/* 3 Glossy 3D Bars */}
          <rect x="4.6" y="14.2" width="4.9" height="9.4" rx="1.7" fill={`url(#${gradSide})`} stroke="rgba(255,255,255,0.32)" strokeWidth="0.55" />
          <rect x="11.6" y="9.4" width="4.9" height="14.2" rx="1.7" fill={`url(#${gradMain})`} stroke="rgba(255,255,255,0.4)" strokeWidth="0.55" />
          <rect x="18.6" y="4.6" width="4.9" height="19" rx="1.7" fill={`url(#${gradTop})`} stroke="rgba(255,255,255,0.52)" strokeWidth="0.55" />
          {/* Bar highlights */}
          <rect x="12.7" y="10.8" width="1.6" height="4" rx="0.8" fill="#FFFFFF" opacity={active ? 0.55 : 0.35} />
          <rect x="19.7" y="6.2" width="1.6" height="5" rx="0.8" fill="#FFFFFF" opacity={active ? 0.65 : 0.4} />
        </>
      )}

      {tabId === 'settings' && (
        <>
          <path
            d="M11.6 3.2H16.4L17.2 6C17.9 6.3 18.6 6.7 19.2 7.2L22 6.4L24.4 10.6L22.4 12.7C22.5 13.5 22.5 14.5 22.4 15.3L24.4 17.4L22 21.6L19.2 20.8C18.6 21.3 17.9 21.7 17.2 22L16.4 24.8H11.6L10.8 22C10.1 21.7 9.4 21.3 8.8 20.8L6 21.6L3.6 17.4L5.6 15.3C5.5 14.5 5.5 13.5 5.6 12.7L3.6 10.6L6 6.4L8.8 7.2C9.4 6.7 10.1 6.3 10.8 6L11.6 3.2Z"
            fill={`url(#${gradMain})`}
            stroke="rgba(255,255,255,0.42)"
            strokeWidth="0.6"
          />
          <circle cx="14" cy="14" r="5.3" fill={`url(#${gradSide})`} opacity="0.5" />
          <circle cx="14" cy="14" r="3.6" fill="#071024" stroke="rgba(255,255,255,0.28)" strokeWidth="0.6" />
        </>
      )}
    </svg>
  );
};
