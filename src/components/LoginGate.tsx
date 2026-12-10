import React, { useState } from 'react';
import { ShieldCheck, Cloud, HardDrive, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PWAInstallButton } from './PWAInstallButton';

export const LoginGate: React.FC = () => {
  const { loginWithGoogle, authError } = useApp();
  const [loading, setLoading] = useState(false);

  const handleSignIn = async () => {
    setLoading(true);
    try {
      await loginWithGoogle();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,#102247_0%,#081226_48%,#050914_100%)] text-[#F8FAFC] flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-4xl bg-[#0B152C]/90 backdrop-blur-xl rounded-3xl border border-sky-400/25 overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.65)] grid grid-cols-1 lg:grid-cols-2 items-stretch">
        {/* Visual Editorial Left Panel */}
        <div className="relative bg-[#071024] text-white flex flex-col justify-between min-h-[260px] lg:min-h-[540px]">
          <img
            src="/src/assets/images/login_hero_freezer_1795710957187.jpg"
            alt="Armada unit freezer komersial SEWAin Aja Freezer SOC"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="relative z-10 p-6 sm:p-8 flex flex-col justify-between h-full bg-gradient-to-t from-[#071024] via-[#0A1D3D]/75 to-transparent">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/ic_sewain_freezer_logo_57c361c8.png"
                alt="Logo SEWAin Aja Freezer SOC"
                className="w-12 h-12 rounded-xl border border-cyan-400/35 object-cover shrink-0 bg-[#0A2540] shadow-[0_0_20px_rgba(56,189,248,0.28)]"
              />
              <div>
                <p className="text-sm font-bold tracking-tight text-white">SEWAin Aja Freezer SOC</p>
                <p className="text-xs text-cyan-300">Solo Raya Cold-Chain Rental</p>
              </div>
            </div>

            <div className="mt-10">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-balance">
                Sistem Manajemen Sewa Freezer Terpadu Wilayah Solo Raya
              </h1>
              <p className="mt-3 text-sm text-slate-200 leading-relaxed">
                Kelola inventaris unit, pelanggan &amp; OCR e-KTP otomatis, transaksi multi-unit,
                GPS lokasi pemasangan, serah terima pengembalian, hingga laporan ROI dalam satu PWA.
              </p>

              <div className="mt-6 grid grid-cols-3 gap-3 border-t border-white/15 pt-5 text-xs">
                <div>
                  <HardDrive className="w-4 h-4 text-cyan-300 mb-1" />
                  <p className="font-semibold text-white">Offline-First</p>
                  <p className="text-slate-300 mt-0.5">IndexedDB lokal</p>
                </div>
                <div>
                  <Cloud className="w-4 h-4 text-cyan-300 mb-1" />
                  <p className="font-semibold text-white">Cloud Sync</p>
                  <p className="text-slate-300 mt-0.5">Firestore real-time</p>
                </div>
                <div>
                  <ShieldCheck className="w-4 h-4 text-cyan-300 mb-1" />
                  <p className="font-semibold text-white">Data Terisolasi</p>
                  <p className="text-slate-300 mt-0.5">Khusus akun Anda</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Right Panel */}
        <div className="p-6 sm:p-10 flex flex-col justify-center bg-[#0D1933]/80">
          <div className="max-w-sm mx-auto w-full">
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Masuk ke Workspace
            </h2>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Gunakan akun Google Anda untuk mengakses data inventaris, pelanggan, dan transaksi
              yang tersinkronisasi aman di Cloud Firestore.
            </p>

            {authError && (
              <div className="mt-4 rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-200">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={loading}
              className="mt-6 w-full min-h-[48px] inline-flex items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 px-5 py-3 text-sm font-semibold text-white hover:from-sky-400 hover:to-cyan-400 shadow-[0_0_24px_rgba(56,189,248,0.35)] disabled:opacity-60 transition-all cursor-pointer"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#E0F2FE"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#BAE6FD"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#F8FAFC"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>{loading ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="mt-5 pt-5 border-t border-white/10 flex flex-col gap-3">
              <PWAInstallButton />
              <p className="text-xs text-slate-400">
                Akses anonim dinonaktifkan. Seluruh data tersimpan terisolasi per akun Google.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
