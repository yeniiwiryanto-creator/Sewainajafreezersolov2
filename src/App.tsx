import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Cloud,
  CloudOff,
  LayoutDashboard,
  MapPin,
  Receipt,
  RefreshCw,
  RotateCcw,
  Settings,
  Snowflake,
  Users,
  X,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import type { MainTab } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginGate } from './components/LoginGate';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { DashboardView } from './modules/DashboardView';
import { UnitsView } from './modules/UnitsView';
import { CustomersView } from './modules/CustomersView';
import { TransactionsView } from './modules/TransactionsView';
import { ReportsView } from './modules/ReportsView';
import { SettingsView } from './modules/SettingsView';
import { LocationsView } from './modules/LocationsView';
import { ReturnsView } from './modules/ReturnsView';

const NAV_TABS: Array<{ id: MainTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: LayoutDashboard },
  { id: 'units', label: 'Data Unit', shortLabel: 'Unit', icon: Snowflake },
  { id: 'customers', label: 'Pelanggan', shortLabel: 'Pelanggan', icon: Users },
  { id: 'transactions', label: 'Transaksi Sewa', shortLabel: 'Transaksi', icon: Receipt },
  { id: 'reports', label: 'Laporan', shortLabel: 'Laporan', icon: BarChart3 },
  { id: 'settings', label: 'Pengaturan', shortLabel: 'Setelan', icon: Settings },
];

const AppShell: React.FC = () => {
  const {
    user,
    authReady,
    settings,
    syncStatus,
    pendingSyncCount,
    isOnline,
    syncNow,
    activeTab,
    setActiveTab,
    toasts,
    dismissToast,
  } = useApp();

  const [gmpQuotaReached, setGmpQuotaReached] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaReached(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Automatically convert all form text inputs & textareas to UPPERCASE while preserving cursor position
  useEffect(() => {
    const SKIP_TYPES = new Set([
      'email',
      'url',
      'password',
      'number',
      'date',
      'datetime-local',
      'time',
      'month',
      'week',
      'color',
      'range',
      'file',
      'checkbox',
      'radio',
      'hidden',
    ]);

    const enforceUppercase = (evt: Event) => {
      if ((evt as InputEvent).isComposing) return;
      const target = evt.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
      if (target.dataset.preserveCase === 'true') return;
      if (target instanceof HTMLInputElement && SKIP_TYPES.has((target.type || 'text').toLowerCase())) {
        return;
      }

      const raw = target.value;
      const upper = raw.toUpperCase();
      if (raw !== upper) {
        const start = target.selectionStart;
        const end = target.selectionEnd;
        target.value = upper;
        if (start !== null && end !== null) {
          try {
            target.setSelectionRange(start, end);
          } catch {
            // Ignore selection errors on unsupported input types
          }
        }
      }
    };

    document.addEventListener('input', enforceUppercase, true);
    document.addEventListener('compositionend', enforceUppercase, true);
    return () => {
      document.removeEventListener('input', enforceUppercase, true);
      document.removeEventListener('compositionend', enforceUppercase, true);
    };
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6">
        <img
          src="/src/assets/images/brand_freezer_icon_1795710956098.jpg"
          alt="SEWAin Aja Freezer SOC"
          referrerPolicy="no-referrer"
          className="w-14 h-14 rounded-2xl shadow-sm"
        />
        <p className="mt-4 text-sm font-semibold text-[#172B4D]">Memuat SEWAin Aja Freezer SOC...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginGate />;
  }

  const renderView = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardView />;
      case 'units':
        return <UnitsView />;
      case 'customers':
        return <CustomersView />;
      case 'transactions':
        return <TransactionsView />;
      case 'reports':
        return <ReportsView />;
      case 'settings':
        return <SettingsView />;
      case 'locations':
        return <LocationsView />;
      case 'returns':
        return <ReturnsView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--brand-bg)] text-[#172B4D]">
      {gmpQuotaReached && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Sticky Top App Bar */}
      <header className="sticky top-0 z-30 bg-[#0A2540] text-white border-b border-white/10 pt-safe no-print">
        <div className="max-w-[960px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          {/* Left: Brand Logo, Name & Real Cloud Sync Trigger */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <img
                src={settings.companyLogo || '/src/assets/images/brand_freezer_icon_1795710956098.jpg'}
                alt={settings.companyName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-xl object-cover border border-white/15 shrink-0 bg-white"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight truncate text-white">
                  {settings.companyName || 'SEWAin Aja Freezer SOC'}
                </p>
                <span className="text-[11px] text-sky-200 inline-flex items-center gap-1 leading-tight">
                  {!isOnline ? (
                    <>
                      <CloudOff className="w-3 h-3 text-[#F59E0B]" />
                      Offline (Lokal)
                    </>
                  ) : syncStatus === 'syncing' ? (
                    <>
                      <RefreshCw className="w-3 h-3 animate-spin text-[#38BDF8]" />
                      Menyinkronkan...
                    </>
                  ) : (
                    <>
                      <Cloud className="w-3 h-3 text-[#10B981]" />
                      Cloud Sync Aktif
                    </>
                  )}
                </span>
              </div>
            </button>
          </div>

          {/* Right: 3 Required Quick Action Buttons + Install button */}
          <div className="flex items-center gap-1 shrink-0">
            <div className="hidden sm:block mr-1">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={syncNow}
              title="Sinkronisasi Cloud"
              aria-label="Sinkronisasi Cloud"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-sky-100 hover:bg-white/10 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('returns')}
              title="Serah Terima Pengembalian Freezer"
              aria-label="Serah Terima Pengembalian Freezer"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                activeTab === 'returns'
                  ? 'bg-[#0284C7] text-white'
                  : 'text-sky-100 hover:bg-white/10'
              }`}
            >
              <RotateCcw className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('locations')}
              title="Lokasi Penggunaan Freezer"
              aria-label="Lokasi Penggunaan Freezer"
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                activeTab === 'locations'
                  ? 'bg-[#0284C7] text-white'
                  : 'text-sky-100 hover:bg-white/10'
              }`}
            >
              <MapPin className="w-5 h-5" />
            </button>
          </div>
        </div>

        <OfflineBanner isOnline={isOnline} pendingCount={pendingSyncCount} />
      </header>

      {/* Proportional Centered Workspace Container (max-width 960px on tablet/desktop) */}
      <div className="flex-1 w-full max-w-[960px] mx-auto flex">
        {/* Desktop Side Navigation Rail */}
        <aside className="hidden md:flex flex-col w-56 shrink-0 border-r border-slate-200 bg-white p-3 gap-1 no-print">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0284C7] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-[#0A2540]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}

          <div className="my-2 border-t border-slate-100" />
          <p className="px-3 text-[11px] font-semibold text-slate-400">Operasional Lapangan</p>

          <button
            type="button"
            onClick={() => setActiveTab('locations')}
            className={`min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'locations'
                ? 'bg-[#0A2540] text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-[#0A2540]'
            }`}
          >
            <MapPin className="w-4 h-4 shrink-0" />
            <span className="truncate">Lokasi Freezer</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('returns')}
            className={`min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'returns'
                ? 'bg-[#0A2540] text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-[#0A2540]'
            }`}
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span className="truncate">Pengembalian</span>
          </button>
        </aside>

        {/* Main Scrollable Content */}
        <main className="flex-1 min-w-0 px-3.5 sm:px-6 py-5 pb-24 md:pb-8">
          {renderView()}
        </main>
      </div>

      {/* Mobile Fixed 6-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Utama"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe no-print"
      >
        <div className="grid grid-cols-6 items-center max-w-[540px] mx-auto">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[54px] py-1.5 px-1 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-[#0284C7]' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[10px] font-semibold tracking-tight leading-none truncate max-w-full">
                  {tab.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast Notifications Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-50 flex flex-col gap-2 max-w-xs sm:max-w-sm w-[calc(100%-1.5rem)] no-print">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl px-3.5 py-2.5 text-xs font-medium text-white shadow-lg flex items-center justify-between gap-2 ${
                t.type === 'success'
                  ? 'bg-[#10B981]'
                  : t.type === 'error'
                    ? 'bg-[#EF4444]'
                    : t.type === 'warning'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#0A2540]'
              }`}
            >
              <span className="leading-snug">{t.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="p-1 rounded hover:bg-white/15 shrink-0"
                aria-label="Tutup notifikasi"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
