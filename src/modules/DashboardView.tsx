import React, { useMemo, useState } from 'react';
import {
  BellRing,
  ChevronRight,
  ExternalLink,
  MapPin,
  Search,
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
  buildGoogleMapsUrl,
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
import { UnitMap, type MapUnitPoint } from '../components/UnitMap';

const RENTED_STATUSES = new Set(['Sedang disewa', 'Disewa', 'Dipesan', 'Dalam pengiriman']);
const MAINT_STATUSES = new Set(['Perawatan', 'Rusak', 'Dalam Perbaikan', 'Maintenance']);

export const DashboardView: React.FC = () => {
  const { data, navigateWithIntent, notify } = useApp();
  const [globalQuery, setGlobalQuery] = useState('');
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

  // Global cross-entity search
  const searchResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return null;

    const customers = data.customers
      .filter(
        (c) =>
          c.nama.toLowerCase().includes(q) ||
          (c.nik || '').toLowerCase().includes(q) ||
          (c.kodePelanggan || '').toLowerCase().includes(q) ||
          (c.lokasiPenggunaanDefault || '').toLowerCase().includes(q)
      )
      .slice(0, 5);

    const units = data.freezer_units
      .filter(
        (u) =>
          u.kodeUnit.toLowerCase().includes(q) ||
          u.namaUnit.toLowerCase().includes(q) ||
          (u.lokasiUnit || '').toLowerCase().includes(q)
      )
      .slice(0, 5);

    const transactions = data.transactions
      .filter(
        (t) =>
          t.nomorInvoice.toLowerCase().includes(q) ||
          (t.customerNama || '').toLowerCase().includes(q) ||
          (t.customerNik || '').toLowerCase().includes(q) ||
          (t.lokasiPenggunaan || '').toLowerCase().includes(q)
      )
      .slice(0, 5);

    const quotations = data.quotations
      .filter(
        (qt) =>
          qt.nomorQuotation.toLowerCase().includes(q) ||
          (qt.namaPerusahaan || '').toLowerCase().includes(q) ||
          (qt.namaPic || '').toLowerCase().includes(q) ||
          (qt.alamatPelanggan || '').toLowerCase().includes(q)
      )
      .slice(0, 5);

    return {
      customers,
      units,
      transactions,
      quotations,
      total: customers.length + units.length + transactions.length + quotations.length,
    };
  }, [globalQuery, data.customers, data.freezer_units, data.transactions, data.quotations]);

  // Monthly omzet & cash-in (last 6 months ending at current running month)
  const monthlyRevenue = useMemo(() => {
    const monthKeys = buildRecentYearMonthKeys(6);
    return computeMonthlyFinancialBreakdown(data.transactions, data.payment_proofs, monthKeys);
  }, [data.payment_proofs, data.transactions, currentMonthKey]);

  const donutData = useMemo(
    () =>
      [
        { name: 'Disewa', value: unitStats.disewa, color: '#0284C7' },
        { name: 'Tersedia', value: unitStats.tersedia, color: '#10B981' },
        { name: 'Maintenance', value: unitStats.maintenance, color: '#F59E0B' },
        { name: 'Hilang', value: unitStats.hilang, color: '#EF4444' },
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

    // Also include rented units that have direct GPS saved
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
    <div className="space-y-6">
      {/* Global Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={globalQuery}
            onChange={(e) => setGlobalQuery(e.target.value)}
            placeholder="Cari Nama Pelanggan, NIK, No. Invoice, No. Quotation, Kode Unit, atau Lokasi..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm text-[#172B4D] placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7] focus:bg-white transition-colors"
          />
        </div>

        {searchResults && (
          <div className="mt-3 pt-3 border-t border-slate-100 space-y-3">
            {searchResults.total === 0 ? (
              <p className="text-xs text-slate-500">
                Tidak ada hasil untuk &ldquo;{globalQuery}&rdquo;.
              </p>
            ) : (
              <>
                {searchResults.customers.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-slate-500 mb-1.5">Pelanggan</p>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {searchResults.customers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'customers', entityId: c.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50 min-h-[44px]"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#172B4D] truncate">{c.nama}</p>
                            <p className="text-xs text-slate-500 font-mono truncate">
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
                    <p className="text-xs font-semibold text-slate-500 mb-1.5">Unit Freezer</p>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {searchResults.units.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'units', entityId: u.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50 min-h-[44px]"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#172B4D] truncate">
                              {u.kodeUnit} · {u.namaUnit}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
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
                    <p className="text-xs font-semibold text-slate-500 mb-1.5">Transaksi Sewa</p>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {searchResults.transactions.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'transactions', entityId: t.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50 min-h-[44px]"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#172B4D] font-mono truncate">
                              {t.nomorInvoice} · {t.customerNama}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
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
                    <p className="text-xs font-semibold text-slate-500 mb-1.5">Quotation / Penawaran Harga</p>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {searchResults.quotations.map((qt) => (
                        <button
                          key={qt.id}
                          type="button"
                          onClick={() => navigateWithIntent({ tab: 'quotations', entityId: qt.id })}
                          className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50 min-h-[44px]"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#172B4D] font-mono truncate">
                              {qt.nomorQuotation} · {qt.namaPerusahaan || qt.namaPic}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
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

      {/* Unit Summary KPI Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[#172B4D]">Ringkasan Armada Freezer</h2>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            Utilisasi {utilPercent}%
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units' })}
            className="rounded-2xl bg-[#0A2540] text-white p-4 text-left hover:opacity-95 transition-opacity"
          >
            <p className="text-xs text-sky-200 font-medium">Total Unit</p>
            <p className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums">{unitStats.total}</p>
            <p className="mt-1 text-[11px] text-slate-300">Seluruh inventaris</p>
          </button>

          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Tersedia' })}
            className="rounded-2xl bg-white border border-slate-200 p-4 text-left hover:border-[#10B981] transition-colors"
          >
            <p className="text-xs font-semibold text-[#10B981]">Tersedia</p>
            <p className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-[#172B4D]">
              {unitStats.tersedia}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Siap disewakan</p>
          </button>

          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Disewa' })}
            className="rounded-2xl bg-white border border-slate-200 p-4 text-left hover:border-[#0284C7] transition-colors"
          >
            <p className="text-xs font-semibold text-[#0284C7]">Disewa</p>
            <p className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-[#172B4D]">
              {unitStats.disewa}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Sedang beroperasi</p>
          </button>

          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Maintenance' })}
            className="rounded-2xl bg-white border border-slate-200 p-4 text-left hover:border-[#F59E0B] transition-colors"
          >
            <p className="text-xs font-semibold text-[#F59E0B]">Maintenance</p>
            <p className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-[#172B4D]">
              {unitStats.maintenance}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Servis / rusak</p>
          </button>

          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'units', action: 'filter:Hilang' })}
            className="col-span-2 sm:col-span-1 rounded-2xl bg-white border border-slate-200 p-4 text-left hover:border-[#EF4444] transition-colors"
          >
            <p className="text-xs font-semibold text-[#EF4444]">Hilang</p>
            <p className="mt-1.5 text-2xl font-extrabold font-mono tabular-nums text-[#172B4D]">
              {unitStats.hilang}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Perlu tindak lanjut</p>
          </button>
        </div>

        {/* Transaction Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-white border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Transaksi Aktif</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#172B4D]">
              {txStats.aktif}
            </p>
          </div>
          <div className="rounded-2xl bg-white border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Transaksi Selesai</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#10B981]">
              {txStats.selesai}
            </p>
          </div>
          <div className="rounded-2xl bg-white border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Total Omzet Tagihan</p>
            <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-[#172B4D] truncate">
              {formatRupiah(txStats.totalTagihanAktif)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {txStats.currentMonthLabel} · {txStats.currentMonthInvoiceCount} transaksi
            </p>
          </div>
          <div className="rounded-2xl bg-white border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Kas Masuk Tercatat</p>
            <p className="mt-1 text-base sm:text-lg font-bold font-mono tabular-nums text-[#0284C7] truncate">
              {formatRupiah(txStats.totalKasMasuk)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Bulan berjalan ({txStats.currentMonthLabel})
            </p>
          </div>
        </div>
      </section>

      {/* Charts Section */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0284C7]" />
                Omzet &amp; Kas Masuk Bulanan (6 Bulan Terakhir)
              </h3>
              <p className="text-xs text-slate-500">
                Perbandingan total omzet tagihan dan kas masuk tercatat per bulan hingga {txStats.currentMonthLabel}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0A2540]" />
                Omzet Tagihan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0284C7]" />
                Kas Masuk
              </span>
            </div>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyRevenue} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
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
                  contentStyle={{ borderRadius: 12, borderColor: '#E2E8F0', fontSize: 12 }}
                />
                <Bar dataKey="omzetTagihan" name="Total Omzet Tagihan" fill="#0A2540" radius={[6, 6, 0, 0]} maxBarSize={28} />
                <Bar dataKey="kasMasuk" name="Kas Masuk Tercatat" fill="#0284C7" radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
              <Snowflake className="w-4 h-4 text-[#0284C7]" />
              Utilisasi Unit
            </h3>
            <p className="text-xs text-slate-500">Komposisi status seluruh unit</p>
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
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: unknown, name: unknown) => [`${val} unit`, String(name)]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-2 border-t border-slate-100">
            {donutData.map((d) => (
              <span key={d.name} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: d.color }} />
                <span>{d.name}:</span>
                <strong className="font-mono tabular-nums text-[#172B4D]">{d.value}</strong>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Due Date Schedule & Web Notification Test */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#172B4D]">Jadwal Jatuh Tempo &amp; Pengingat</h3>
            <p className="text-xs text-slate-500">
              Pantau tagihan hari ini, H-7, dan keterlambatan pembayaran
            </p>
          </div>
          <button
            type="button"
            onClick={handleTestNotification}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#0284C7] px-3.5 py-2 text-xs font-semibold text-[#0284C7] hover:bg-sky-50 transition-colors whitespace-nowrap shrink-0"
          >
            <BellRing className="w-4 h-4" />
            Uji Notifikasi Browser
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100">
          <button
            type="button"
            onClick={() => setDueTab('today')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors px-2 whitespace-nowrap ${
              dueTab === 'today' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-slate-600'
            }`}
          >
            Hari Ini ({dueSchedules.today.length})
          </button>
          <button
            type="button"
            onClick={() => setDueTab('soon')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors px-2 whitespace-nowrap ${
              dueTab === 'soon' ? 'bg-white text-[#0A2540] shadow-xs' : 'text-slate-600'
            }`}
          >
            Segera ({dueSchedules.soon.length})
          </button>
          <button
            type="button"
            onClick={() => setDueTab('overdue')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors px-2 whitespace-nowrap ${
              dueTab === 'overdue' ? 'bg-white text-[#EF4444] shadow-xs' : 'text-slate-600'
            }`}
          >
            Terlambat ({dueSchedules.overdue.length})
          </button>
        </div>

        {currentDueList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-[#10B981]" />
            <span>Tidak ada transaksi pada kategori jatuh tempo ini.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {currentDueList.map((tx) => {
              const delta = diffDaysFromToday(tx.tanggalJatuhTempo);
              const waMsg = `Halo ${tx.customerNama}, pengingat sewa freezer invoice ${tx.nomorInvoice} jatuh tempo ${formatDateId(tx.tanggalJatuhTempo)}. Sisa tagihan: ${formatRupiah(tx.sisaTagihan)}. Terima kasih — SEWAin Aja Freezer SOC.`;
              return (
                <div
                  key={tx.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      {delta < 0 ? (
                        <AlertCircle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                      )}
                      <span className="font-mono font-semibold text-[#172B4D]">{tx.nomorInvoice}</span>
                      <span className="text-slate-400">·</span>
                      <span className={delta < 0 ? 'font-semibold text-[#EF4444]' : 'text-slate-600'}>
                        {delta < 0 ? `Terlambat ${Math.abs(delta)} hari` : delta === 0 ? 'Jatuh tempo hari ini' : `H-${delta}`}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#172B4D] mt-0.5 truncate">{tx.customerNama}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Jatuh tempo {formatDateId(tx.tanggalJatuhTempo)} · Sisa {formatRupiah(tx.sisaTagihan)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={buildWhatsAppLink(tx.customerWa, waMsg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3 rounded-lg bg-[#10B981] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-600"
                    >
                      WhatsApp
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => navigateWithIntent({ tab: 'transactions', entityId: tx.id })}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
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
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#0284C7]" />
              Peta Lokasi Unit Sewa Aktif (Solo Raya)
            </h3>
            <p className="text-xs text-slate-500">
              {activeMapPoints.length} titik koordinat GPS aktif terdeteksi
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigateWithIntent({ tab: 'locations' })}
            className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-[#0284C7] hover:bg-sky-50 whitespace-nowrap"
          >
            Kelola GPS
          </button>
        </div>
        <UnitMap points={activeMapPoints} height={260} />
      </section>
    </div>
  );
};
