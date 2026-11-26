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
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-4xl bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm grid grid-cols-1 lg:grid-cols-2 items-stretch">
        {/* Visual Editorial Left Panel */}
        <div className="relative bg-[#0A2540] text-white flex flex-col justify-between min-h-[260px] lg:min-h-[540px]">
          <img
            src="/src/assets/images/login_hero_freezer_1795710957187.jpg"
            alt="Armada unit freezer komersial SEWAin Aja Freezer SOC"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="relative z-10 p-6 sm:p-8 flex flex-col justify-between h-full bg-gradient-to-t from-[#0A2540] via-[#0A2540]/70 to-transparent">
            <div className="flex items-center gap-3">
              <img
                src="/src/assets/images/brand_freezer_icon_1795710956098.jpg"
                alt="Logo SEWAin Aja Freezer SOC"
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl border border-white/20 object-cover shrink-0"
              />
              <div>
                <p className="text-sm font-bold tracking-tight text-white">SEWAin Aja Freezer SOC</p>
                <p className="text-xs text-[#38BDF8]">Solo Raya Cold-Chain Rental</p>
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
                  <HardDrive className="w-4 h-4 text-[#38BDF8] mb-1" />
                  <p className="font-semibold text-white">Offline-First</p>
                  <p className="text-slate-300 mt-0.5">IndexedDB lokal</p>
                </div>
                <div>
                  <Cloud className="w-4 h-4 text-[#38BDF8] mb-1" />
                  <p className="font-semibold text-white">Cloud Sync</p>
                  <p className="text-slate-300 mt-0.5">Firestore real-time</p>
                </div>
                <div>
                  <ShieldCheck className="w-4 h-4 text-[#38BDF8] mb-1" />
                  <p className="font-semibold text-white">Data Terisolasi</p>
                  <p className="text-slate-300 mt-0.5">Khusus akun Anda</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Right Panel */}
        <div className="p-6 sm:p-10 flex flex-col justify-center">
          <div className="max-w-sm mx-auto w-full">
            <h2 className="text-xl sm:text-2xl font-bold text-[#172B4D] tracking-tight">
              Masuk ke Workspace
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Gunakan akun Google Anda untuk mengakses data inventaris, pelanggan, dan transaksi
              yang tersinkronisasi aman di Cloud Firestore.
            </p>

            {authError && (
              <div className="mt-4 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={handleSignIn}
              disabled={loading}
              className="mt-6 w-full min-h-[48px] inline-flex items-center justify-center gap-3 rounded-xl bg-[#0A2540] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0284C7] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>{loading ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="mt-5 pt-5 border-t border-slate-100 flex flex-col gap-3">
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
