import React, { useMemo, useState } from 'react';
import {
  BellRing,
  ChevronRight,
  ExternalLink,
  MapPin,
  Search,
  SlidersHorizontal,
  Snowflake,
  TrendingUp,
  AlertCircle,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../context/AppContext';
import {
  buildWhatsAppLink,
  diffDaysFromToday,
  formatDateId,
  formatRupiah,
  sendBrowserNotification,
} from '../utils/format';
import {
  buildRecentYearMonthKeys,
  computeCurrentMonthSummary,
  computeMonthlyFinancialBreakdown,
  getCurrentYearMonthKey,
} from '../utils/financials';
import { buildDueReminderWhatsAppMessage } from '../utils/transactionWhatsApp';
import { UnitMap, type MapUnitPoint } from '../components/UnitMap';
import {
  IconOmzetInvoice3D,
  IconTxActive3D,
  IconTxDone3D,
  IconWalletCash3D,
  Kpi3DArtwork,
  UtilizationRing3D,
} from '../components/DashboardIcons3D';

const RENTED_STATUSES = new Set(['Sedang disewa', 'Disewa', 'Dipesan', 'Dalam pengiriman']);
const MAINT_STATUSES = new Set(['Perawatan', 'Rusak', 'Dalam Perbaikan', 'Maintenance']);

type SearchScope = 'all' | 'customers' | 'units' | 'transactions' | 'quotations';

export const DashboardView: React.FC = () => {
  const { data, settings, navigateWithIntent, notify } = useApp();
  const [globalQuery, setGlobalQuery] = useState('');
  const [showSearchFilters, setShowSearchFilters] = useState(false);
  const [searchScope, setSearchScope] = useState<SearchScope>('all');
  const [dueTab, setDueTab] = useState<'today' | 'soon' | 'overdue'>('today');

  const unitStats = useMemo(() => {
    const total = data.freezer_units.length;
    const tersedia = data.freezer_units.filter((u) => u.statusUnit === 'Tersedia').length;
    const disewa = data.freezer_units.filter((u) => RENTED_STATUSES.has(u.statusUnit)).length;
    const maintenance = data.freezer_units.filter((u) => MAINT_STATUSES.has(u.statusUnit)).length;
    const hilang = data.freezer_units.filter((u) => u.statusUnit === 'Hilang').length;
    const lainnya = Math.max(0, total - tersedia - disewa - maintenance - hilang);
    return { total, tersedia, disewa, maintenance, hilang, lainnya };
  }, [data.freezer_units]);

  const currentMonthKey = getCurrentYearMonthKey();

  const txStats = useMemo(() => {
    const aktif = data.transactions.filter(
      (t) => t.statusPenyewaan === 'Dalam Penyewaan' || t.statusPenyewaan === 'Booking'
    ).length;
    const selesai = data.transactions.filter((t) => t.statusPenyewaan === 'Selesai').length;
    const currentMonth = computeCurrentMonthSummary(data.transactions, data.payment_proofs);
    return {
      aktif,
      selesai,
      currentMonthLabel: currentMonth.fullLabel,
      currentMonthInvoiceCount: currentMonth.invoiceCount,
      totalTagihanAktif: currentMonth.omzetTagihan,
      totalKasMasuk: currentMonth.kasMasuk,
    };
  }, [data.transactions, data.payment_proofs, currentMonthKey]);

  // Global cross-entity search with interactive scope filtering
  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return null;

    const customers =
      searchScope === 'all' || searchScope === 'customers'
        ? data.customers
            .filter(
              (c) =>
                c.nama.toLowerCase().includes(q) ||
                (c.nik || '').toLowerCase().includes(q) ||
                (c.kodePelanggan || '').toLowerCase().includes(q) ||
                (c.lokasiPenggunaanDefault || '').toLowerCase().includes(q)
            )
            .slice(0, 5)
        : [];

    const units =
      searchScope === 'all' || searchScope === 'units'
        ? data.freezer_units
            .filter(
              (u) =>
                u.kodeUnit.toLowerCase().includes(q) ||
                u.namaUnit.toLowerCase().includes(q) ||
                (u.lokasiUnit || '').toLowerCase().includes(q)
            )
            .slice(0, 5)
        : [];

    const transactions =
      searchScope === 'all' || searchScope === 'transactions'
        ? data.transactions
            .filter(
              (t) =>
                t.nomorInvoice.toLowerCase().includes(q) ||
                (t.customerNama || '').toLowerCase().includes(q) ||
                (t.customerNik || '').toLowerCase().includes(q) ||
                (t.lokasiPenggunaan || '').toLowerCase().includes(q)
            )
            .slice(0, 5)
        : [];

    const quotations =
      searchScope === 'all' || searchScope === 'quotations'
        ? data.quotations
            .filter(
              (qt) =>
                qt.nomorQuotation.toLowerCase().includes(q) ||
                (qt.namaPerusahaan || '').toLowerCase().includes(q) ||
                (qt.namaPic || '').toLowerCase().includes(q) ||
                (qt.alamatPelanggan || '').toLowerCase().includes(q)
            )
            .slice(0, 5)
        : [];

    return {
      customers,
      units,
      transactions,
      quotations,
      total: customers.length + units.length + transactions.length + quotations.length,
    };
  }, [globalQuery, searchScope, data.customers, data.freezer_units, data.transactions, data.quotations]);

  // Monthly omzet & cash-in (last 6 months ending at current running month)
  const monthlyRevenue = useMemo(() => {
    const monthKeys = buildRecentYearMonthKeys(6);
    return computeMonthlyFinancialBreakdown(data.transactions, data.payment_proofs, monthKeys);
  }, [data.payment_proofs, data.transactions, currentMonthKey]);

  const donutData = useMemo(
    () =>
      [
        { name: 'Disewa', value: unitStats.disewa, color: '#38BDF8' },
        { name: 'Tersedia', value: unitStats.tersedia, color: '#10B981' },
        { name: 'Maintenance', value: unitStats.maintenance, color: '#F59E0B' },
        { name: 'Hilang', value: unitStats.hilang, color: '#F43F5E' },
        ...(unitStats.lainnya > 0
          ? [{ name: 'Lainnya', value: unitStats.lainnya, color: '#94A3B8' }]
          : []),
      ].filter((d) => d.value > 0),
    [unitStats]
  );

  // Active rented units GPS points for map
  const activeMapPoints = useMemo<MapUnitPoint[]>(() => {
    const points: MapUnitPoint[] = [];
    const activeTx = data.transactions.filter(
      (t) => t.statusPenyewaan === 'Dalam Penyewaan' || t.statusPenyewaan === 'Booking'
    );

    const seenUnitIds = new Set<string>();
    for (const tx of activeTx) {
      const items = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
      const cust = data.customers.find((c) => c.id === tx.customerId);
      for (const it of items) {
        const unit = data.freezer_units.find((u) => u.id === it.unitId);
        const lat = unit?.gpsLat ?? tx.gpsLat ?? cust?.gpsLat;
        const lng = unit?.gpsLng ?? tx.gpsLng ?? cust?.gpsLng;
        if (typeof lat === 'number' && typeof lng === 'number' && !Number.isNaN(lat) && !Number.isNaN(lng)) {
          seenUnitIds.add(it.unitId);
          points.push({
            id: `${tx.id}_${it.unitId}`,
            kodeUnit: it.kodeUnit,
            namaUnit: it.namaUnit,
            customerNama: tx.customerNama,
            lokasi: tx.lokasiPenggunaan || unit?.lokasiUnit || '',
            lat,
            lng,
            status: unit?.statusUnit || 'Disewa',
          });
        }
      }
    }

    for (const u of data.freezer_units) {
      if (
        RENTED_STATUSES.has(u.statusUnit) &&
        !seenUnitIds.has(u.id) &&
        typeof u.gpsLat === 'number' &&
        typeof u.gpsLng === 'number'
      ) {
        points.push({
          id: u.id,
          kodeUnit: u.kodeUnit,
          namaUnit: u.namaUnit,
          lokasi: u.lokasiUnit || '',
          lat: u.gpsLat,
          lng: u.gpsLng,
          status: u.statusUnit,
        });
      }
    }

    return points;
  }, [data.transactions, data.transaction_unit_items, data.freezer_units, data.customers]);

  // Due date schedule lists
  const dueSchedules = useMemo(() => {
    const active = data.transactions.filter(
      (t) => t.statusPenyewaan !== 'Selesai' && t.statusPenyewaan !== 'Dibatalkan' && t.tanggalJatuhTempo
    );
    const today = active.filter((t) => diffDaysFromToday(t.tanggalJatuhTempo) === 0);
    const soon = active.filter((t) => {
      const d = diffDaysFromToday(t.tanggalJatuhTempo);
      return d > 0 && d <= 7;
    });
    const overdue = active.filter((t) => diffDaysFromToday(t.tanggalJatuhTempo) < 0);
    return { today, soon, overdue };
  }, [data.transactions]);

  const currentDueList =
    dueTab === 'today' ? dueSchedules.today : dueTab === 'soon' ? dueSchedules.soon : dueSchedules.overdue;

  const handleTestNotification = async () => {
    const summary = `Jatuh tempo hari ini: ${dueSchedules.today.length} · Segera: ${dueSchedules.soon.length} · Terlambat: ${dueSchedules.overdue.length}`;
    const res = await sendBrowserNotification('Pengingat SEWAin Aja Freezer SOC', summary);
    if (res.ok) {
      notify('Notifikasi pengingat berhasil dikirim ke browser.', 'success');
    } else {
      notify(res.reason || 'Notifikasi browser tidak tersedia.', 'warning');
    }
  };

  const utilPercent =
    unitStats.total > 0 ? Math.round((unitStats.disewa / unitStats.total) * 100) : 0;

  return (
    <div className="space-y-5 text-[#F8FAFC]">
      {/* Global Frosted Glass Search Bar */}
      <div className="rounded-2xl bg-[#0D1A33]/75 backdrop-blur-xl border border-sky-400/20 p-3 shadow-[0_10px_32px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.08)]">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-preserve-case="true"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Cari Nama Pelanggan, NIK, No. Invoice, No. Quotation..."
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-500/35 bg-[#081226]/90 text-sm text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-cyan-400/70 focus:bg-[#0A162E] transition-colors"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowSearchFilters((v) => !v)}
            aria-label="Filter pencarian"
            title="Filter pencarian"
            className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center shrink-0 transition-all cursor-pointer ${
              showSearchFilters || searchScope !== 'all'
                ? 'bg-gradient-to-b from-sky-500/35 to-cyan-600/25 border-cyan-400/60 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.28)]'
                : 'bg-gradient-to-b from-slate-700/50 to-slate-800/60 border-white/15 text-slate-200 hover:border-sky-400/40 shadow-[inset_0_1px_1px_rgba(255,255,255,0.18)]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {showSearchFilters && (
          <div className="mt-2.5 pt-2.5 border-t border-white/10 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 'customers', label: 'Pelanggan' },
                { id: 'units', label: 'Unit' },
                { id: 'transactions', label: 'Transaksi' },
                { id: 'quotations', label: 'Quotation' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSearchScope(opt.id)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  searchScope === opt.id
                    ? 'bg-cyan-500/25 border border-cyan-400/50 text-cyan-100'
                    : 'bg-white/[0.05] border border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {searchResults && (
          <div className="mt-3 pt-3 border-t border-white/10 space-y-3">
            {searchResults.total === 0 ? (
              <p className="text-xs text-slate-400">
                Tidak ada hasil untuk &ldquo;{globalQuery}&rdquo;.
              </p>
            ) : (
              <>
                {searchResults.customers.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-sky-300 mb-1.5">Pelanggan</p>
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#081226]/70 overflow-hidden">
                      {searchResults.customers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'customers', entityId: c.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-white/[0.06] min-h-[44px] cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#F8FAFC] truncate">{c.nama}</p>
                            <p className="text-xs text-slate-400 font-mono truncate">
                              {c.kodePelanggan} · NIK {c.nik || '-'} · {c.lokasiPenggunaanDefault || c.alamatKtp || '-'}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.units.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-sky-300 mb-1.5">Unit Freezer</p>
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#081226]/70 overflow-hidden">
                      {searchResults.units.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'units', entityId: u.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-white/[0.06] min-h-[44px] cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#F8FAFC] truncate">
                              {u.kodeUnit} · {u.namaUnit}
                            </p>
                            <p className="text-xs text-slate-400 truncate">
                              {u.statusUnit} · {u.lokasiUnit || '-'}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.transactions.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-sky-300 mb-1.5">Transaksi Sewa</p>
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#081226]/70 overflow-hidden">
                      {searchResults.transactions.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'transactions', entityId: t.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-white/[0.06] min-h-[44px] cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#F8FAFC] font-mono truncate">
                              {t.nomorInvoice} · {t.customerNama}
                            </p>
                            <p className="text-xs text-slate-400 truncate">
                              {t.statusPenyewaan} · {t.statusPembayaran} · {formatRupiah(t.totalTagihan)}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {searchResults.quotations.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-sky-300 mb-1.5">Quotation / Penawaran Harga</p>
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#081226]/70 overflow-hidden">
                      {searchResults.quotations.map((qt) => (
                        <button
                          key={qt.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'quotations', entityId: qt.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-white/[0.06] min-h-[44px] cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#F8FAFC] font-mono truncate">
                              {qt.nomorQuotation} · {qt.namaPerusahaan || qt.namaPic}
                            </p>
                            <p className="text-xs text-slate-400 truncate">
                              {qt.status} · {formatDateId(qt.tanggalQuotation)} · {formatRupiah(qt.grandTotal)}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Section 1: Ringkasan Armada Freezer */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#F8FAFC]">
            Ringkasan Armada Freezer
          </h2>
          <UtilizationRing3D percent={utilPercent} />
        </div>

        {/* 5 Premium 3D Glassmorphic Metric Cards */}
        <div className="grid grid-cols-2 gap-3">
          {/* Row 1 Left: Hero — Total Unit */}
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units' })}
            className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#163164] via-[#13224A] to-[#231C5E] border border-cyan-400/50 p-3.5 sm:p-4 text-left shadow-[0_10px_28px_rgba(14,165,233,0.18),inset_0_1px_1px_rgba(255,255,255,0.16)] hover:border-cyan-300/75 hover:-translate-y-0.5 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="min-w-0 z-10">
                <p className="text-xs sm:text-sm font-semibold text-slate-100">Total Unit</p>
                <p className="mt-1.5 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-white leading-none">
                  {unitStats.total}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs text-slate-300/90 leading-snug">
                  Seluruh inventaris
                </p>
              </div>
              <Kpi3DArtwork
                variant="total"
                className="w-[74px] h-[74px] sm:w-[96px] sm:h-[96px] -mr-1.5 transition-transform duration-200 group-hover:scale-105"
              />
            </div>
          </button>

          {/* Row 1 Right: Tersedia */}
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Tersedia' })}
            className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0B2A2B] via-[#0B1E28] to-[#091822] border border-emerald-400/50 p-3.5 sm:p-4 text-left shadow-[0_10px_28px_rgba(16,185,129,0.16),inset_0_1px_1px_rgba(255,255,255,0.12)] hover:border-emerald-300/75 hover:-translate-y-0.5 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="min-w-0 z-10">
                <p className="text-xs sm:text-sm font-semibold text-emerald-400">Tersedia</p>
                <p className="mt-1.5 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-white leading-none">
                  {unitStats.tersedia}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs text-slate-300/90 leading-snug">
                  Siap disewakan
                </p>
              </div>
              <Kpi3DArtwork
                variant="tersedia"
                className="w-[74px] h-[74px] sm:w-[96px] sm:h-[96px] -mr-1.5 transition-transform duration-200 group-hover:scale-105"
              />
            </div>
          </button>

          {/* Row 2 Left: Disewa */}
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Disewa' })}
            className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0B2444] via-[#0B1C35] to-[#081529] border border-sky-400/50 p-3.5 sm:p-4 text-left shadow-[0_10px_28px_rgba(56,189,248,0.18),inset_0_1px_1px_rgba(255,255,255,0.12)] hover:border-sky-300/75 hover:-translate-y-0.5 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="min-w-0 z-10">
                <p className="text-xs sm:text-sm font-semibold text-sky-400">Disewa</p>
                <p className="mt-1.5 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-white leading-none">
                  {unitStats.disewa}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs text-slate-300/90 leading-snug">
                  Sedang beroperasi
                </p>
              </div>
              <Kpi3DArtwork
                variant="disewa"
                className="w-[74px] h-[74px] sm:w-[96px] sm:h-[96px] -mr-1.5 transition-transform duration-200 group-hover:scale-105"
              />
            </div>
          </button>

          {/* Row 2 Right: Maintenance */}
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Maintenance' })}
            className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#272013] via-[#1C1A1E] to-[#121420] border border-amber-400/50 p-3.5 sm:p-4 text-left shadow-[0_10px_28px_rgba(245,158,11,0.16),inset_0_1px_1px_rgba(255,255,255,0.12)] hover:border-amber-300/75 hover:-translate-y-0.5 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="min-w-0 z-10">
                <p className="text-xs sm:text-sm font-semibold text-amber-400">Maintenance</p>
                <p className="mt-1.5 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-white leading-none">
                  {unitStats.maintenance}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs text-slate-300/90 leading-snug">
                  Servis / rusak
                </p>
              </div>
              <Kpi3DArtwork
                variant="maintenance"
                className="w-[74px] h-[74px] sm:w-[96px] sm:h-[96px] -mr-1.5 transition-transform duration-200 group-hover:scale-105"
              />
            </div>
          </button>

          {/* Row 3 Full-Width: Hilang */}
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Hilang' })}
            className="group col-span-2 relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#2E1320] via-[#211321] to-[#161322] border border-rose-400/50 px-4 py-3.5 sm:px-5 sm:py-4 text-left shadow-[0_10px_28px_rgba(244,63,94,0.18),inset_0_1px_1px_rgba(255,255,255,0.12)] hover:border-rose-300/75 hover:-translate-y-0.5 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 z-10">
                <p className="text-xs sm:text-sm font-semibold text-rose-400">Hilang</p>
                <p className="mt-1.5 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-white leading-none">
                  {unitStats.hilang}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs text-slate-300/90">
                  Perlu tindak lanjut
                </p>
              </div>
              <Kpi3DArtwork
                variant="hilang"
                className="w-[78px] h-[78px] sm:w-[96px] sm:h-[96px] transition-transform duration-200 group-hover:scale-105"
              />
            </div>
          </button>
        </div>
      </section>

      {/* Section 2: Aktivitas Transaksi */}
      <section className="space-y-3">
        <h2 className="text-base font-bold tracking-tight text-[#F8FAFC]">
          Aktivitas Transaksi
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'transactions' })}
            className="rounded-2xl bg-[#0D1A33]/85 backdrop-blur-md border border-sky-400/30 p-3.5 sm:p-4 text-left flex items-center gap-3 shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-sky-300/60 transition-all cursor-pointer"
          >
            <IconTxActive3D className="w-10 h-10 sm:w-12 sm:h-12" />
            <div className="min-w-0">
              <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-white leading-tight">
                {txStats.aktif}
              </p>
              <p className="text-xs text-slate-300 truncate">Transaksi Aktif</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'transactions' })}
            className="rounded-2xl bg-[#0B1D2E]/85 backdrop-blur-md border border-emerald-400/30 p-3.5 sm:p-4 text-left flex items-center gap-3 shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-emerald-300/60 transition-all cursor-pointer"
          >
            <IconTxDone3D className="w-10 h-10 sm:w-12 sm:h-12" />
            <div className="min-w-0">
              <p className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-white leading-tight">
                {txStats.selesai}
              </p>
              <p className="text-xs text-slate-300 truncate">Transaksi Selesai</p>
            </div>
          </button>
        </div>
      </section>

      {/* Section 3: Ringkasan Keuangan */}
      <section className="space-y-3">
        <h2 className="text-base font-bold tracking-tight text-[#F8FAFC]">
          Ringkasan Keuangan
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'reports' })}
            className="rounded-2xl bg-gradient-to-br from-[#191A42]/90 via-[#121936]/90 to-[#0C142B]/90 backdrop-blur-md border border-violet-400/35 p-3 sm:p-4 text-left shadow-[0_8px_24px_rgba(99,102,241,0.16),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-violet-300/60 transition-all cursor-pointer"
          >
            <div className="flex items-start gap-2 sm:gap-3">
              <IconOmzetInvoice3D className="w-9 h-9 sm:w-12 sm:h-12 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs font-medium text-slate-300 leading-tight">
                  Total Omzet Tagihan
                </p>
                <p className="mt-1 text-sm sm:text-xl font-extrabold font-mono tabular-nums tracking-tight text-white truncate">
                  {formatRupiah(txStats.totalTagihanAktif)}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[10px] sm:text-[11px] text-slate-400 truncate">
              {txStats.currentMonthLabel} · {txStats.currentMonthInvoiceCount} transaksi
            </p>
          </button>

          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'reports' })}
            className="rounded-2xl bg-gradient-to-br from-[#0B2338]/90 via-[#0C1B33]/90 to-[#0A1428]/90 backdrop-blur-md border border-cyan-400/35 p-3 sm:p-4 text-left shadow-[0_8px_24px_rgba(34,211,238,0.16),inset_0_1px_0_rgba(255,255,255,0.1)] hover:border-cyan-300/60 transition-all cursor-pointer"
          >
            <div className="flex items-start gap-2 sm:gap-3">
              <IconWalletCash3D className="w-9 h-9 sm:w-12 sm:h-12 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] sm:text-xs font-medium text-slate-300 leading-tight">
                  Kas Masuk Tercatat
                </p>
                <p className="mt-1 text-sm sm:text-xl font-extrabold font-mono tabular-nums tracking-tight text-cyan-300 drop-shadow-[0_0_12px_rgba(34,211,238,0.35)] truncate">
                  {formatRupiah(txStats.totalKasMasuk)}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[10px] sm:text-[11px] text-slate-400 truncate">
              Bulan berjalan ({txStats.currentMonthLabel})
            </p>
          </button>
        </div>
      </section>

      {/* Charts Section (Midnight Dark Glass) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-[#0D1A33]/85 backdrop-blur-md border border-sky-400/20 p-4 sm:p-5 shadow-[0_8px_28px_rgba(0,0,0,0.3)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-cyan-400" />
                Omzet &amp; Kas Masuk Bulanan (6 Bulan Terakhir)
              </h3>
              <p className="text-xs text-slate-400">
                Perbandingan total omzet tagihan dan kas masuk tercatat per bulan hingga {txStats.currentMonthLabel}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-300 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#818CF8]" />
                Omzet Tagihan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#22D3EE]" />
                Kas Masuk
              </span>
            </div>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyRevenue} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}jt` : `${Math.round(v / 1000)}rb`)}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [formatRupiah(Number(value)), String(name)]}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload as { fullLabel?: string } | undefined;
                    return row?.fullLabel || String(label);
                  }}
                  contentStyle={{
                    borderRadius: 12,
                    borderColor: 'rgba(56,189,248,0.3)',
                    backgroundColor: '#0A152C',
                    color: '#F8FAFC',
                    fontSize: 12,
                  }}
                  itemStyle={{ color: '#E2E8F0' }}
                />
                <Bar dataKey="omzetTagihan" name="Total Omzet Tagihan" fill="#818CF8" radius={[6, 6, 0, 0]} maxBarSize={28} />
                <Bar dataKey="kasMasuk" name="Kas Masuk Tercatat" fill="#22D3EE" radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-[#0D1A33]/85 backdrop-blur-md border border-sky-400/20 p-4 sm:p-5 flex flex-col justify-between shadow-[0_8px_28px_rgba(0,0,0,0.3)]">
          <div>
            <h3 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
              <Snowflake className="w-4 h-4 text-cyan-400" />
              Utilisasi Unit
            </h3>
            <p className="text-xs text-slate-400">Komposisi status seluruh unit</p>
          </div>

          {donutData.length === 0 ? (
            <div className="h-[190px] flex flex-col items-center justify-center text-center text-xs text-slate-400">
              Belum ada data unit freezer.
            </div>
          ) : (
            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={76}
                    paddingAngle={2}
                    stroke="rgba(8,18,38,0.8)"
                    strokeWidth={2}
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: unknown, name: unknown) => [`${val} unit`, String(name)]}
                    contentStyle={{
                      borderRadius: 12,
                      borderColor: 'rgba(56,189,248,0.3)',
                      backgroundColor: '#0A152C',
                      color: '#F8FAFC',
                      fontSize: 12,
                    }}
                    itemStyle={{ color: '#E2E8F0' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-300 pt-2 border-t border-white/10">
            {donutData.map((d) => (
              <span key={d.name} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: d.color }} />
                <span>{d.name}:</span>
                <strong className="font-mono tabular-nums text-white">{d.value}</strong>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Due Date Schedule & Web Notification Test */}
      <section className="rounded-2xl bg-[#0D1A33]/85 backdrop-blur-md border border-sky-400/20 p-4 sm:p-5 space-y-4 shadow-[0_8px_28px_rgba(0,0,0,0.3)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#F8FAFC]">Jadwal Jatuh Tempo &amp; Pengingat</h3>
            <p className="text-xs text-slate-400">
              Pantau tagihan hari ini, H-7, dan keterlambatan pembayaran
            </p>
          </div>
          <button
            type="button"
            onClick={handleTestNotification}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BellRing className="w-4 h-4" />
            Uji Notifikasi Browser
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#081226]/90 border border-white/10">
          <button
            type="button"
            onClick={() => setDueTab('today')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors px-2 whitespace-nowrap cursor-pointer ${
              dueTab === 'today'
                ? 'bg-sky-500/25 border border-sky-400/40 text-white shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Hari Ini ({dueSchedules.today.length})
          </button>
          <button
            type="button"
            onClick={() => setDueTab('soon')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors px-2 whitespace-nowrap cursor-pointer ${
              dueTab === 'soon'
                ? 'bg-sky-500/25 border border-sky-400/40 text-white shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Segera ({dueSchedules.soon.length})
          </button>
          <button
            type="button"
            onClick={() => setDueTab('overdue')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors px-2 whitespace-nowrap cursor-pointer ${
              dueTab === 'overdue'
                ? 'bg-rose-500/25 border border-rose-400/45 text-rose-200 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Terlambat ({dueSchedules.overdue.length})
          </button>
        </div>

        {currentDueList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-[#081226]/50 p-6 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            <span>Tidak ada transaksi pada kategori jatuh tempo ini.</span>
          </div>
        ) : (
          <div className="divide-y divide-white/10 border border-white/10 rounded-xl bg-[#081226]/65 overflow-hidden">
            {currentDueList.map((tx) => {
              const delta = diffDaysFromToday(tx.tanggalJatuhTempo);
              const txItems = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
              const txCustomer = data.customers.find((c) => c.id === tx.customerId) || null;
              const waPhone = tx.customerWa || txCustomer?.noWa || txCustomer?.noHp || '';
              const waMsg = buildDueReminderWhatsAppMessage({
                tx,
                items: txItems,
                units: data.freezer_units,
                customer: txCustomer,
                companySignature: settings.companyName,
              });
              return (
                <div
                  key={tx.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      {delta < 0 ? (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                      <span className="font-mono font-semibold text-sky-200">{tx.nomorInvoice}</span>
                      <span className="text-slate-500">·</span>
                      <span className={delta < 0 ? 'font-semibold text-rose-400' : 'text-slate-300'}>
                        {delta < 0 ? `Terlambat ${Math.abs(delta)} hari` : delta === 0 ? 'Jatuh tempo hari ini' : `H-${delta}`}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-white mt-0.5 truncate">{tx.customerNama}</p>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      Jatuh tempo {formatDateId(tx.tanggalJatuhTempo)} · Sisa {formatRupiah(tx.sisaTagihan)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={buildWhatsAppLink(waPhone, waMsg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-500"
                    >
                      WhatsApp
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => navigateWithIntent({ tab: 'transactions', entityId: tx.id })}
                      className="min-h-[40px] px-3 rounded-lg border border-white/15 bg-white/[0.06] text-xs font-semibold text-slate-100 hover:bg-white/10 cursor-pointer"
                    >
                      Detail
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Units Map */}
      <section className="rounded-2xl bg-[#0D1A33]/85 backdrop-blur-md border border-sky-400/20 p-4 sm:p-5 space-y-3 shadow-[0_8px_28px_rgba(0,0,0,0.3)]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#F8FAFC] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-cyan-400" />
              Peta Lokasi Unit Sewa Aktif (Solo Raya)
            </h3>
            <p className="text-xs text-slate-400">
              {activeMapPoints.length} titik koordinat GPS aktif terdeteksi
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'locations' })}
            className="min-h-[40px] px-3 rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap cursor-pointer"
          >
            Kelola GPS
          </button>
        </div>
        <div className="rounded-xl overflow-hidden border border-white/10">
          <UnitMap points={activeMapPoints} height={260} />
        </div>
      </section>
    </div>
  );
};
