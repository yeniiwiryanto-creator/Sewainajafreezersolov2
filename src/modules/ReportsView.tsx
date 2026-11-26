import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, TrendingUp, Award, CalendarClock, Plus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { FreezerUnit } from '../types';
import { formatDateId, formatRupiah } from '../utils/format';
import { exportRowsToSpreadsheet } from '../utils/excelBackup';

type ReportSubTab = 'investment' | 'revenue' | 'extensions' | 'hakmilik';

export const ReportsView: React.FC = () => {
  const { data, upsertRecord, notify } = useApp();
  const [subTab, setSubTab] = useState<ReportSubTab>('investment');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Revenue per unit map (from allocations & transaction items)
  const unitRevenueMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const alloc of data.unit_payment_allocations) {
      map.set(alloc.unitId, (map.get(alloc.unitId) || 0) + Number(alloc.nominalAlokasi || 0));
    }
    // Fallback for items without explicit allocations yet
    if (data.unit_payment_allocations.length === 0) {
      for (const item of data.transaction_unit_items) {
        map.set(item.unitId, (map.get(item.unitId) || 0) + Number(item.hargaSewa || 0));
      }
    }
    return map;
  }, [data.unit_payment_allocations, data.transaction_unit_items]);

  const handleAddCicilan = async (unit: FreezerUnit) => {
    const step = unit.cicilanPerBulan > 0 ? unit.cicilanPerBulan : 500000;
    const nextTotal = (unit.totalPembayaranCicilan || 0) + step;
    const nextStatus =
      unit.hargaPembelian > 0 && nextTotal >= unit.hargaPembelian
        ? 'LUNAS'
        : 'DIBAYAR SEBAGIAN';
    await upsertRecord('freezer_units', {
      ...unit,
      totalPembayaranCicilan: nextTotal,
      statusInvestasi: nextStatus,
    });
    notify(`Cicilan modal ${unit.kodeUnit} ditambah ${formatRupiah(step)} (${nextStatus}).`, 'success');
  };

  // Filtered revenue payments
  const filteredPayments = useMemo(() => {
    return data.payment_proofs.filter((p) => {
      const d = (p.tanggalBayar || '').slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      return true;
    });
  }, [data.payment_proofs, dateFrom, dateTo]);

  const totalFilteredRevenue = useMemo(
    () => filteredPayments.reduce((s, p) => s + Number(p.nominal || 0), 0),
    [filteredPayments]
  );

  const handleExportRevenue = (format: 'xlsx' | 'csv') => {
    const rows = filteredPayments.map((p) => {
      const tx = data.transactions.find((t) => t.id === p.transactionId);
      return {
        Tanggal: formatDateId(p.tanggalBayar),
        Invoice: tx?.nomorInvoice || '-',
        Pelanggan: tx?.customerNama || '-',
        Metode: p.metode,
        Nominal: p.nominal,
        Catatan: p.catatan || '',
      };
    });
    exportRowsToSpreadsheet(rows, `Laporan_Pendapatan_SEWAin_${new Date().toISOString().slice(0, 10)}`, format);
    notify(`Laporan pendapatan berhasil diekspor ke ${format.toUpperCase()}.`, 'success');
  };

  // All extensions flattened
  const allExtensions = useMemo(() => {
    const list: Array<{
      parentInvoice: string;
      customerNama: string;
      childInvoiceNumber: string;
      tanggalPerpanjangan: string;
      durasiHariTambahan: number;
      tanggalJatuhTempoBaru: string;
      nominal: number;
      catatan: string;
    }> = [];
    for (const tx of data.transactions) {
      for (const ex of tx.extensionHistory || []) {
        list.push({
          parentInvoice: tx.nomorInvoice,
          customerNama: tx.customerNama,
          ...ex,
        });
      }
    }
    return list.sort((a, b) => b.tanggalPerpanjangan.localeCompare(a.tanggalPerpanjangan));
  }, [data.transactions]);

  // Sewa Hak Milik progress items
  const hakMilikItems = useMemo(() => {
    return data.transaction_unit_items
      .filter((i) => i.programSewa === 'Sewa Hak Milik')
      .map((i) => {
        const tx = data.transactions.find((t) => t.id === i.transactionId);
        return {
          ...i,
          nomorInvoice: tx?.nomorInvoice || '-',
          customerNama: tx?.customerNama || '-',
        };
      });
  }, [data.transaction_unit_items, data.transactions]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-[#172B4D]">Laporan &amp; Investasi ROI</h2>
        <p className="text-xs text-slate-500">
          Pantau modal pembelian unit, pendapatan kas, riwayat perpanjangan, dan progres Sewa Hak Milik.
        </p>
      </div>

      {/* 4 Sub-Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100">
        {[
          { id: 'investment', label: 'Investasi & ROI' },
          { id: 'revenue', label: 'Pendapatan & Export' },
          { id: 'extensions', label: 'Riwayat Perpanjangan' },
          { id: 'hakmilik', label: 'Sewa Hak Milik' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as ReportSubTab)}
            className={`min-h-[42px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === tab.id ? 'bg-white text-[#0A2540] shadow-xs' : 'text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. Investasi & ROI */}
      {subTab === 'investment' && (
        <div className="space-y-3">
          {data.freezer_units.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada unit freezer untuk dihitung ROI.</p>
          ) : (
            data.freezer_units.map((u) => {
              const rev = unitRevenueMap.get(u.id) || 0;
              const modal = Number(u.hargaPembelian || 0);
              const roi = modal > 0 ? Math.round((rev / modal) * 100) : 0;
              const cicilanPct =
                modal > 0 ? Math.min(100, Math.round(((u.totalPembayaranCicilan || 0) / modal) * 100)) : 0;

              return (
                <div key={u.id} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono font-bold text-[#0284C7]">
                        {u.kodeUnit} · Owner: {u.owner || '-'} · {u.statusInvestasi}
                      </p>
                      <h3 className="text-sm font-bold text-[#172B4D]">{u.namaUnit}</h3>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <p className="text-xs text-slate-500">ROI Pendapatan</p>
                      <p className={`text-base font-extrabold ${roi >= 100 ? 'text-[#10B981]' : 'text-[#0284C7]'}`}>
                        {roi}%
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums bg-[#F8FAFC] rounded-xl p-3">
                    <div>
                      <p className="font-sans text-[11px] text-slate-500">Harga Beli</p>
                      <p className="font-bold text-[#172B4D]">{formatRupiah(modal)}</p>
                    </div>
                    <div>
                      <p className="font-sans text-[11px] text-slate-500">Cicilan Terbayar</p>
                      <p className="font-bold text-[#0A2540]">{formatRupiah(u.totalPembayaranCicilan)}</p>
                    </div>
                    <div>
                      <p className="font-sans text-[11px] text-slate-500">Pendapatan Sewa</p>
                      <p className="font-bold text-[#10B981]">{formatRupiah(rev)}</p>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>Progres Pelunasan Modal Unit</span>
                      <span className="font-mono font-semibold">{cicilanPct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full bg-[#0284C7] rounded-full" style={{ width: `${cicilanPct}%` }} />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleAddCicilan(u)}
                      className="min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-semibold text-[#172B4D] hover:bg-slate-50 inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#0284C7]" />
                      Bayar 1x Cicilan Modal ({formatRupiah(u.cicilanPerBulan || 500000)})
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 2. Laporan Pendapatan & Export CSV/XLSX */}
      {subTab === 'revenue' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Dari Tanggal</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Sampai Tanggal</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div>
                <p className="text-xs text-slate-500">Total Pendapatan Terfilter ({filteredPayments.length} transaksi bayar)</p>
                <p className="text-xl font-extrabold font-mono tabular-nums text-[#0284C7]">
                  {formatRupiah(totalFilteredRevenue)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportRevenue('xlsx')}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#0A2540] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0284C7]"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Export XLSX
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRevenue('csv')}
                  className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-[#172B4D] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <Download className="w-4 h-4" />
                  Export CSV
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
            {filteredPayments.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">Belum ada pembayaran pada rentang tanggal ini.</p>
            ) : (
              filteredPayments.map((p) => {
                const tx = data.transactions.find((t) => t.id === p.transactionId);
                return (
                  <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-[#172B4D]">
                        {tx?.customerNama || '-'} · <span className="font-mono text-[#0284C7]">{tx?.nomorInvoice || '-'}</span>
                      </p>
                      <p className="text-slate-500">
                        {formatDateId(p.tanggalBayar)} · {p.metode} {p.catatan ? `· ${p.catatan}` : ''}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#10B981] shrink-0">
                      {formatRupiah(p.nominal)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 3. Riwayat Perpanjangan Sewa */}
      {subTab === 'extensions' && (
        <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
          {allExtensions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <CalendarClock className="w-7 h-7 text-slate-300" />
              <span>Belum ada riwayat perpanjangan sewa.</span>
            </div>
          ) : (
            allExtensions.map((ex, idx) => (
              <div key={idx} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-mono font-bold text-[#0A2540]">
                    {ex.parentInvoice} → {ex.childInvoiceNumber}
                  </p>
                  <p className="text-sm font-bold text-[#172B4D]">{ex.customerNama}</p>
                  <p className="text-slate-500">
                    Diperpanjang {formatDateId(ex.tanggalPerpanjangan)} (+{ex.durasiHariTambahan} hari, jatuh tempo baru{' '}
                    {formatDateId(ex.tanggalJatuhTempoBaru)})
                  </p>
                </div>
                <span className="font-mono font-bold text-[#0284C7] text-sm">{formatRupiah(ex.nominal)}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* 4. Progres Sewa Hak Milik */}
      {subTab === 'hakmilik' && (
        <div className="space-y-3">
          {hakMilikItems.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <Award className="w-7 h-7 text-slate-300" />
              <span>Belum ada unit yang menggunakan program Sewa Hak Milik (12–24 bulan).</span>
            </div>
          ) : (
            hakMilikItems.map((item) => {
              const totalBln = item.periodeHakMilikBulan || 12;
              const ke = item.pembayaranKe || 1;
              const pct = Math.min(100, Math.round((ke / totalBln) * 100));
              return (
                <div key={item.id} className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono text-[#0284C7]">
                        {item.kodeUnit} · {item.nomorInvoice}
                      </p>
                      <h3 className="text-sm font-bold text-[#172B4D]">
                        {item.namaUnit} — {item.customerNama}
                      </h3>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        pct >= 100 ? 'text-[#10B981]' : 'text-[#0284C7]'
                      }`}
                    >
                      {item.statusHakMilik || (pct >= 100 ? 'Lunas / Hak Milik' : 'Berjalan')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600 font-mono">
                    <span>Pembayaran ke-{ke} dari {totalBln} bulan</span>
                    <strong>{pct}%</strong>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct >= 100 ? 'bg-[#10B981]' : 'bg-[#0284C7]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
