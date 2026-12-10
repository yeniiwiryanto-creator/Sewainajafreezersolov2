import React from 'react';
import {
  BarChart3,
  FileSpreadsheet,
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
import { SyncStatusPopover } from './components/SyncStatusPopover';
import { NavIcon3D } from './components/DashboardIcons3D';
import { DashboardView } from './modules/DashboardView';
import { UnitsView } from './modules/UnitsView';
import { CustomersView } from './modules/CustomersView';
import { QuotationsView } from './modules/QuotationsView';
import { TransactionsView } from './modules/TransactionsView';
import { ReportsView } from './modules/ReportsView';
import { SettingsView } from './modules/SettingsView';
import { LocationsView } from './modules/LocationsView';
import { ReturnsView } from './modules/ReturnsView';

const NAV_TABS: Array<{ id: MainTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: LayoutDashboard },
  { id: 'units', label: 'Data Unit', shortLabel: 'Unit', icon: Snowflake },
  { id: 'customers', label: 'Pelanggan', shortLabel: 'Pelanggan', icon: Users },
  { id: 'quotations', label: 'Quotation / Penawaran', shortLabel: 'Quotation', icon: FileSpreadsheet },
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
    pendingSyncItems,
    lastSyncedAt,
    isOnline,
    syncNow,
    activeTab,
    setActiveTab,
    toasts,
    dismissToast,
  } = useApp();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#060B18] flex flex-col items-center justify-center p-6">
        <img
          src="/assets/aistudio/ic_sewain_freezer_logo_57c361c8.png"
          alt="SEWAin Aja Freezer SOC"
          className="w-20 h-20 rounded-2xl shadow-[0_0_28px_rgba(56,189,248,0.3)] border border-sky-400/35 object-cover bg-[#0A2540]"
        />
        <p className="mt-4 text-sm font-semibold text-sky-100">Memuat SEWAin Aja Freezer SOC...</p>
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
      case 'quotations':
        return <QuotationsView />;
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
    <div className="min-h-screen flex flex-col bg-[radial-gradient(ellipse_at_top,#0F1E3A_0%,#080E1A_52%,#050912_100%)] text-[#F8FAFC] transition-colors">
      {/* Sticky Top App Bar — Midnight Frosted Glass */}
      <header className="sticky top-0 z-30 bg-[#080E1A]/92 backdrop-blur-xl text-white border-b border-slate-800/80 shadow-[0_6px_24px_rgba(0,0,0,0.38)] pt-safe no-print">
        <div className="max-w-[1040px] mx-auto px-3 sm:px-5 h-[62px] flex items-center justify-between gap-2">
          {/* Left: Glossy Framed Brand Logo, Name & Interactive Cloud Sync Status Popover */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="shrink-0 rounded-xl p-0.5 bg-gradient-to-br from-cyan-400/45 via-sky-500/20 to-indigo-500/35 shadow-[0_0_18px_rgba(56,189,248,0.25)] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer"
              aria-label="Kembali ke Dashboard"
            >
              <img
                src={settings.companyLogo || '/assets/aistudio/ic_sewain_freezer_logo_57c361c8.png'}
                alt={settings.companyName}
                className="w-9 h-9 rounded-[10px] object-cover bg-[#0A2540]"
              />
            </button>
            <div className="min-w-0 flex flex-col items-start">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="text-sm sm:text-[15px] font-extrabold tracking-tight leading-tight truncate text-white max-w-full text-left hover:text-cyan-200 transition-colors cursor-pointer"
              >
                {settings.companyName || 'SEWAin Aja Freezer SOC'}
              </button>
              <SyncStatusPopover
                isOnline={isOnline}
                syncStatus={syncStatus}
                lastSyncedAt={lastSyncedAt}
                pendingSyncItems={pendingSyncItems}
                onSyncNow={syncNow}
              />
            </div>
          </div>

          {/* Right: 3 Circular 3D Frosted Glass Quick Action Buttons + Install button */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block mr-0.5">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={syncNow}
              title="Sinkronisasi Cloud"
              aria-label="Sinkronisasi Cloud"
              className="w-10 h-10 rounded-full flex items-center justify-center bg-gradient-to-b from-white/[0.13] to-white/[0.04] border border-white/20 text-sky-100 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_4px_12px_rgba(0,0,0,0.35)] hover:border-cyan-400/50 hover:text-cyan-200 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('returns')}
              title="Serah Terima Pengembalian Freezer"
              aria-label="Serah Terima Pengembalian Freezer"
              className={`w-10 h-10 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
                activeTab === 'returns'
                  ? 'bg-gradient-to-b from-sky-400 to-cyan-600 border-cyan-300 text-white shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                  : 'bg-gradient-to-b from-white/[0.13] to-white/[0.04] border-white/20 text-sky-100 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_4px_12px_rgba(0,0,0,0.35)] hover:border-cyan-400/50 hover:text-cyan-200'
              }`}
            >
              <RotateCcw className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('locations')}
              title="Lokasi Penggunaan Freezer"
              aria-label="Lokasi Penggunaan Freezer"
              className={`w-10 h-10 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
                activeTab === 'locations'
                  ? 'bg-gradient-to-b from-sky-400 to-cyan-600 border-cyan-300 text-white shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                  : 'bg-gradient-to-b from-white/[0.13] to-white/[0.04] border-white/20 text-sky-100 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_4px_12px_rgba(0,0,0,0.35)] hover:border-cyan-400/50 hover:text-cyan-200'
              }`}
            >
              <MapPin className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>

        <OfflineBanner isOnline={isOnline} pendingCount={pendingSyncCount} />
      </header>

      {/* Proportional Centered Workspace Container */}
      <div className="flex-1 w-full max-w-[1040px] mx-auto flex">
        {/* Desktop Midnight Side Navigation Rail */}
        <aside className="hidden md:flex flex-col w-60 shrink-0 border-r border-sky-400/15 bg-[#071024]/95 p-3 gap-1 no-print">
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-cyan-500/25 to-sky-500/15 border border-cyan-400/45 text-white shadow-[0_0_18px_rgba(34,211,238,0.18)]'
                    : 'border border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <NavIcon3D tabId={tab.id} active={active} className="w-5 h-5" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}

          <div className="my-2 border-t border-white/10" />
          <p className="px-3 text-[11px] font-semibold text-slate-400">Operasional Lapangan</p>

          <button
            type="button"
            onClick={() => setActiveTab('locations')}
            className={`min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'locations'
                ? 'bg-gradient-to-r from-cyan-500/25 to-sky-500/15 border border-cyan-400/45 text-white'
                : 'border border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <MapPin className="w-4 h-4 shrink-0 text-cyan-300" />
            <span className="truncate">Lokasi Freezer</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('returns')}
            className={`min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'returns'
                ? 'bg-gradient-to-r from-cyan-500/25 to-sky-500/15 border border-cyan-400/45 text-white'
                : 'border border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <RotateCcw className="w-4 h-4 shrink-0 text-cyan-300" />
            <span className="truncate">Pengembalian</span>
          </button>
        </aside>

        {/* Main Scrollable Content */}
        <main className="flex-1 min-w-0 px-3.5 sm:px-6 py-5 pb-24 md:pb-8">
          {renderView()}
        </main>
      </div>

      {/* Mobile Fixed 7-Tab Frosted Glass Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Utama"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#080E1A]/95 backdrop-blur-xl border-t border-slate-800/80 shadow-[0_-8px_28px_rgba(0,0,0,0.45)] pb-safe no-print"
      >
        <div className="grid grid-cols-7 items-center max-w-[600px] mx-auto">
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative min-h-[60px] py-1.5 px-0.5 flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-[#38BDF8]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-9 h-[2.5px] rounded-full bg-[#38BDF8] shadow-[0_0_12px_rgba(56,189,248,0.95)]"
                  />
                )}
                <NavIcon3D tabId={tab.id} active={active} className="w-6 h-6" />
                <span className="text-[9.5px] font-semibold tracking-tight leading-none truncate max-w-full">
                  {tab.shortLabel}
                </span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="w-1 h-1 rounded-full bg-[#38BDF8] shadow-[0_0_8px_rgba(56,189,248,0.95)]"
                  />
                )}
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
