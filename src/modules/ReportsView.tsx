import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Award, CalendarClock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDateId, formatRupiah } from '../utils/format';
import {
  computeMonthlyFinancialBreakdown,
  getCappedPaymentHistory,
  getCurrentYearMonthKey,
} from '../utils/financials';
import { exportRowsToSpreadsheet } from '../utils/excelBackup';

type ReportSubTab = 'revenue' | 'extensions' | 'hakmilik';

export const ReportsView: React.FC = () => {
  const { data, notify } = useApp();
  const [subTab, setSubTab] = useState<ReportSubTab>('revenue');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Recorded payments strictly up to Lunas per invoice
  const cappedPayments = useMemo(
    () => getCappedPaymentHistory(data.transactions, data.payment_proofs),
    [data.transactions, data.payment_proofs]
  );

  const currentMonthKey = getCurrentYearMonthKey();
  const monthlySummary = useMemo(
    () => computeMonthlyFinancialBreakdown(data.transactions, data.payment_proofs),
    [data.transactions, data.payment_proofs]
  );

  // Filtered revenue payments
  const filteredPayments = useMemo(() => {
    return cappedPayments.filter((p) => {
      const d = (p.tanggalBayar || '').slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      return true;
    });
  }, [cappedPayments, dateFrom, dateTo]);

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
      biayaLain?: number;
      catatanBiayaLain?: string;
      metodePembayaran?: 'Transfer' | 'Cash' | 'QRIS' | string;
      buktiFoto?: string;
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
        <h2 className="text-lg font-bold text-white tracking-tight">Laporan Operasional &amp; Keuangan</h2>
        <p className="text-xs text-slate-400">
          Pantau pendapatan kas, riwayat perpanjangan sewa, dan progres Sewa Hak Milik.
        </p>
      </div>

      {/* 3 Sub-Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0B1220]/90 border border-sky-400/20">
        {[
          { id: 'revenue', label: 'Pendapatan & Export' },
          { id: 'extensions', label: 'Riwayat Perpanjangan' },
          { id: 'hakmilik', label: 'Sewa Hak Milik' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as ReportSubTab)}
            className={`min-h-[42px] px-2.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              subTab === tab.id
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-[0_0_16px_rgba(56,189,248,0.3)]'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. Laporan Pendapatan & Export CSV/XLSX */}
      {subTab === 'revenue' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.35)] p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-sky-100 mb-1">Dari Tanggal</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-sky-100 mb-1">Sampai Tanggal</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-white/10">
              <div>
                <p className="text-xs text-slate-400">Total Pendapatan Terfilter ({filteredPayments.length} transaksi bayar)</p>
                <p className="text-xl font-extrabold font-mono tabular-nums text-cyan-300 drop-shadow-[0_0_10px_rgba(34,211,238,0.25)]">
                  {formatRupiah(totalFilteredRevenue)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportRevenue('xlsx')}
                  className="min-h-[42px] px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:from-sky-400 hover:to-cyan-400 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Export XLSX
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRevenue('csv')}
                  className="min-h-[42px] px-3.5 rounded-xl border border-sky-400/30 bg-white/[0.06] text-sky-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white/[0.12] cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Export CSV
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.35)] overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-white">Rekap Omzet &amp; Kas Masuk per Bulan</h3>
                <p className="text-[11px] text-slate-400">
                  Perhitungan bulanan untuk Total Omzet Tagihan dan Kas Masuk Tercatat (maks. Lunas per invoice)
                </p>
              </div>
            </div>
            {monthlySummary.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Belum ada data transaksi bulanan.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#0B1220] text-slate-400 border-b border-white/10">
                    <tr>
                      <th className="text-left font-semibold px-4 py-2.5">Bulan</th>
                      <th className="text-right font-semibold px-3 py-2.5">Transaksi</th>
                      <th className="text-right font-semibold px-3 py-2.5">Total Omzet Tagihan</th>
                      <th className="text-right font-semibold px-4 py-2.5">Kas Masuk Tercatat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {monthlySummary.map((row) => {
                      const isCurrent = row.monthKey === currentMonthKey;
                      return (
                        <tr
                          key={row.monthKey}
                          className={isCurrent ? 'bg-sky-500/15' : 'hover:bg-white/[0.04]'}
                        >
                          <td className="px-4 py-2.5 font-semibold text-white">
                            {row.fullLabel}
                            {isCurrent && (
                              <span className="ml-2 text-[11px] font-semibold text-cyan-300">
                                (Bulan Berjalan)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                            {row.invoiceCount}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-white">
                            {formatRupiah(row.omzetTagihan)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-cyan-300">
                            {formatRupiah(row.kasMasuk)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 divide-y divide-white/10">
            {filteredPayments.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Belum ada pembayaran pada rentang tanggal ini.</p>
            ) : (
              filteredPayments.map((p) => {
                const tx = data.transactions.find((t) => t.id === p.transactionId);
                return (
                  <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-white">
                        {tx?.customerNama || '-'} · <span className="font-mono text-cyan-300">{tx?.nomorInvoice || '-'}</span>
                      </p>
                      <p className="text-slate-400">
                        {formatDateId(p.tanggalBayar)} · {p.metode} {p.catatan ? `· ${p.catatan}` : ''}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-emerald-400 shrink-0">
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
        <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 divide-y divide-white/10">
          {allExtensions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
              <CalendarClock className="w-7 h-7 text-slate-500" />
              <span>Belum ada riwayat perpanjangan sewa.</span>
            </div>
          ) : (
            allExtensions.map((ex, idx) => (
              <div key={idx} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-mono font-bold text-cyan-300">
                    {ex.parentInvoice} → {ex.childInvoiceNumber}
                    {ex.metodePembayaran && (
                      <span className="ml-2 font-sans text-sky-300">· {ex.metodePembayaran}</span>
                    )}
                  </p>
                  <p className="text-sm font-bold text-white">{ex.customerNama}</p>
                  <p className="text-slate-400">
                    Diperpanjang {formatDateId(ex.tanggalPerpanjangan)} (+{ex.durasiHariTambahan} hari, jatuh tempo baru{' '}
                    {formatDateId(ex.tanggalJatuhTempoBaru)})
                    {(Number(ex.biayaLain) || 0) > 0
                      ? ` · Biaya Lain: ${formatRupiah(Number(ex.biayaLain))}${
                          ex.catatanBiayaLain ? ` (${ex.catatanBiayaLain})` : ''
                        }`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {ex.buktiFoto && (
                    <img
                      src={ex.buktiFoto}
                      alt="Bukti bayar perpanjangan"
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border border-white/15"
                    />
                  )}
                  <span className="font-mono font-bold text-cyan-300 text-sm">
                    {formatRupiah((Number(ex.nominal) || 0) + (Number(ex.biayaLain) || 0))}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 4. Progres Sewa Hak Milik */}
      {subTab === 'hakmilik' && (
        <div className="space-y-3">
          {hakMilikItems.length === 0 ? (
            <div className="rounded-2xl bg-[#111B2E]/90 border border-sky-400/20 p-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
              <Award className="w-7 h-7 text-slate-500" />
              <span>Belum ada unit yang menggunakan program Sewa Hak Milik (12–24 bulan).</span>
            </div>
          ) : (
            hakMilikItems.map((item) => {
              const totalBln = item.periodeHakMilikBulan || 12;
              const ke = item.pembayaranKe || 1;
              const pct = Math.min(100, Math.round((ke / totalBln) * 100));
              return (
                <div key={item.id} className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono text-cyan-300">
                        {item.kodeUnit} · {item.nomorInvoice}
                      </p>
                      <h3 className="text-sm font-bold text-white">
                        {item.namaUnit} — {item.customerNama}
                      </h3>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        pct >= 100 ? 'text-emerald-400' : 'text-cyan-300'
                      }`}
                    >
                      {item.statusHakMilik || (pct >= 100 ? 'Lunas / Hak Milik' : 'Berjalan')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-300 font-mono">
                    <span>Pembayaran ke-{ke} dari {totalBln} bulan</span>
                    <strong className="text-white">{pct}%</strong>
                  </div>
                  <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-400' : 'bg-gradient-to-r from-sky-500 to-cyan-300'}`}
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
