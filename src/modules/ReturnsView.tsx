import React, { useMemo, useState } from 'react';
import { Download, Eye, Loader2, RotateCcw, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { RETURN_CONDITIONS, type FreezerReturn, type ReturnCondition } from '../types';
import { formatDateId, generateId, generateReturnCode, toUpperText, todayIsoDate } from '../utils/format';
import { generateReturnPdf, generateReturnPdfPreview } from '../utils/pdfGenerator';
import { PhotoUploader } from '../components/PhotoUploader';
import { SignaturePad } from '../components/SignaturePad';
import { PdfPreviewModal, type PdfPreviewDoc } from '../components/PdfPreviewModal';
import { usePdfAutoOpenPreference } from '../utils/pdfAutoOpen';
import { prepareTransparentReturnSignatures } from '../utils/signatureBgRemove';

import { mapReturnConditionToUnitStatus } from '../utils/unitReturn';

export const ReturnsView: React.FC = () => {
  const { user, data, settings, upsertRecord, notify } = useApp();

  const [transactionId, setTransactionId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [tanggalPengembalian, setTanggalPengembalian] = useState(todayIsoDate());
  const [kondisiKembali, setKondisiKembali] = useState<ReturnCondition>('Baik');
  const [statusUnitBaru, setStatusUnitBaru] = useState<'Tersedia' | 'Maintenance' | 'Hilang' | 'Dalam Perbaikan'>('Tersedia');
  const [catatanKondisi, setCatatanKondisi] = useState('');
  const [namaPetugas, setNamaPetugas] = useState(
    settings.officerName?.trim() || user?.displayName || ''
  );
  const [fotoSlots, setFotoSlots] = useState<string[]>(['', '', '', '']);
  const [customerSig, setCustomerSig] = useState('');
  const [officerSig, setOfficerSig] = useState(settings.officerSignature || '');
  const [saving, setSaving] = useState(false);
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<PdfPreviewDoc | null>(null);
  const [downloadingReturnId, setDownloadingReturnId] = useState<string | null>(null);
  const [autoOpenPdf] = usePdfAutoOpenPreference();

  const activeTransactions = useMemo(
    () =>
      data.transactions.filter(
        (t) => t.statusPenyewaan === 'Dalam Penyewaan' || t.statusPenyewaan === 'Booking'
      ),
    [data.transactions]
  );

  const unitsInSelectedTx = useMemo(() => {
    if (!transactionId) return [];
    return data.transaction_unit_items.filter((i) => i.transactionId === transactionId);
  }, [data.transaction_unit_items, transactionId]);

  const handleConditionChange = (cond: ReturnCondition) => {
    setKondisiKembali(cond);
    setStatusUnitBaru(mapReturnConditionToUnitStatus(cond));
  };

  const handleSubmitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const tx = data.transactions.find((t) => t.id === transactionId);
    const item = unitsInSelectedTx.find((i) => i.unitId === unitId);
    if (!tx || !item) {
      notify('Pilih transaksi aktif dan unit yang dikembalikan.', 'error');
      return;
    }

    setSaving(true);
    try {
      const nomorDokumen = generateReturnCode(data.freezer_returns.map((r) => r.nomorDokumen));
      const retRecord: FreezerReturn = {
        id: generateId('ret'),
        userId: user.uid,
        nomorDokumen,
        transactionId: tx.id,
        nomorInvoice: tx.nomorInvoice,
        customerId: tx.customerId,
        customerNama: toUpperText(tx.customerNama),
        unitId: item.unitId,
        kodeUnit: toUpperText(item.kodeUnit),
        namaUnit: toUpperText(item.namaUnit),
        tanggalPengembalian,
        kondisiKembali,
        statusUnitBaru,
        catatanKondisi: toUpperText(catatanKondisi),
        fotoSlots: fotoSlots.filter(Boolean).slice(0, 4),
        customerSignature: customerSig,
        officerSignature: officerSig || settings.officerSignature || '',
        namaPetugas: toUpperText(namaPetugas) || toUpperText(settings.officerName) || toUpperText(user.displayName) || 'PETUGAS',
      };

      await upsertRecord('freezer_returns', retRecord);

      // Update unit status automatically -> 'Tersedia', 'Maintenance', 'Hilang', or 'Dalam Perbaikan'
      const unitDoc = data.freezer_units.find((u) => u.id === item.unitId);
      if (unitDoc) {
        const nextLokasi =
          statusUnitBaru === 'Tersedia'
            ? 'GUDANG SOLO'
            : statusUnitBaru === 'Hilang'
              ? unitDoc.lokasiUnit || 'HILANG - PERLU TINDAK LANJUT'
              : 'WORKSHOP MAINTENANCE';
        await upsertRecord('freezer_units', {
          ...unitDoc,
          statusUnit: statusUnitBaru,
          kondisiUnit: toUpperText(catatanKondisi ? `${kondisiKembali} - ${catatanKondisi}` : kondisiKembali),
          lokasiUnit: nextLokasi,
          kodePelanggan: statusUnitBaru === 'Hilang' ? unitDoc.kodePelanggan || '' : '',
          namaPelanggan: statusUnitBaru === 'Hilang' ? unitDoc.namaPelanggan || toUpperText(tx.customerNama) : '',
        });
      }

      // Check if all units in the transaction are now returned -> set transaction to 'Selesai'
      const existingReturnedIds = new Set(
        data.freezer_returns.filter((r) => r.transactionId === tx.id).map((r) => r.unitId)
      );
      existingReturnedIds.add(item.unitId);
      const allReturned = unitsInSelectedTx.every((u) => existingReturnedIds.has(u.unitId));
      if (allReturned) {
        await upsertRecord('transactions', {
          ...tx,
          statusPenyewaan: 'Selesai',
        });
      }

      notify(
        `Pengembalian ${nomorDokumen} tersimpan. Unit → ${statusUnitBaru}${
          allReturned ? ', Transaksi → Selesai.' : '.'
        }`,
        'success'
      );

      // Reset form
      setTransactionId('');
      setUnitId('');
      setCatatanKondisi('');
      setFotoSlots(['', '', '', '']);
      setCustomerSig('');
      setOfficerSig(settings.officerSignature || '');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan pengembalian.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-white flex items-center gap-2 tracking-tight">
          <RotateCcw className="w-5 h-5 text-cyan-300" />
          Serah Terima Pengembalian Freezer
        </h2>
        <p className="text-xs text-slate-400">
          Otomatis menerbitkan nomor RET/SAF/YYYY/XXXX, memperbarui status unit &amp; transaksi, serta PDF Bukti Pengembalian.
        </p>
      </div>

      <form
        onSubmit={handleSubmitReturn}
        className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.35)] p-4 sm:p-5 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">
              Transaksi Aktif *
            </label>
            <select
              required
              value={transactionId}
              onChange={(e) => {
                const nextTxId = e.target.value;
                setTransactionId(nextTxId);
                const first = data.transaction_unit_items.find((i) => i.transactionId === nextTxId);
                setUnitId(first?.unitId || '');
                if (!customerSig && nextTxId) {
                  const txSig = data.transaction_signatures.find((s) => s.transactionId === nextTxId);
                  const txObj = data.transactions.find((t) => t.id === nextTxId);
                  const custSig = txObj
                    ? data.customers.find((c) => c.id === txObj.customerId)?.customerSignature
                    : '';
                  if (txSig?.customerSignature || custSig) {
                    setCustomerSig(txSig?.customerSignature || custSig || '');
                  }
                }
              }}
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
            >
              <option value="">-- Pilih Transaksi Aktif ({activeTransactions.length}) --</option>
              {activeTransactions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nomorInvoice} — {t.customerNama}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Unit Dikembalikan *</label>
            <select
              required
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
            >
              <option value="">-- Pilih Unit dalam Transaksi --</option>
              {unitsInSelectedTx.map((u) => (
                <option key={u.id} value={u.unitId}>
                  {u.kodeUnit} — {u.namaUnit}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Tanggal Pengembalian</label>
            <input
              type="date"
              value={tanggalPengembalian}
              onChange={(e) => setTanggalPengembalian(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Nama Petugas Penerima</label>
            <input
              value={namaPetugas}
              onChange={(e) => setNamaPetugas(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {/* Condition Checklist */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-cyan-300">Checklist Kondisi Unit Saat Kembali</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {RETURN_CONDITIONS.map((cond) => (
              <button
                key={cond}
                type="button"
                onClick={() => handleConditionChange(cond)}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold text-left transition-all cursor-pointer ${
                  kondisiKembali === cond
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-white shadow-[0_0_14px_rgba(34,211,238,0.2)]'
                    : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {cond}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">
              Status Unit Otomatis Setelah Kembali
            </label>
            <select
              value={statusUnitBaru}
              onChange={(e) =>
                setStatusUnitBaru(
                  e.target.value as 'Tersedia' | 'Maintenance' | 'Hilang' | 'Dalam Perbaikan'
                )
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
            >
              <option value="Tersedia">Tersedia (Siap Disewakan Kembali)</option>
              <option value="Maintenance">Maintenance (Tidak Bisa Disewakan Selama Perbaikan)</option>
              <option value="Hilang">Hilang (Perlu Tindak Lanjut)</option>
              <option value="Dalam Perbaikan">Dalam Perbaikan (Perlu Servis/Teknisi)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Catatan Pemeriksaan</label>
            <input
              value={catatanKondisi}
              onChange={(e) => setCatatanKondisi(e.target.value)}
              placeholder="Kelengkapan keranjang, kunci, karet pintu, kompresor..."
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-bold text-cyan-300">4 Slot Foto Dokumentasi Pengembalian</h4>
          <PhotoUploader
            labels={['Body Depan', 'Bagian Dalam', 'Kelengkapan / Kabel', 'Detail Kerusakan / Kondisi']}
            values={fotoSlots}
            onChange={setFotoSlots}
            entityType="freezer_return"
            entityId={unitId || 'return'}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SignaturePad label="Tanda Tangan Pelanggan" value={customerSig} onChange={setCustomerSig} height={120} />
          <SignaturePad label="Tanda Tangan Petugas" value={officerSig} onChange={setOfficerSig} height={120} />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-sm font-semibold inline-flex items-center gap-2 hover:from-sky-400 hover:to-cyan-400 shadow-[0_0_16px_rgba(56,189,248,0.3)] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Memproses...' : 'Simpan Berita Acara Pengembalian'}
          </button>
        </div>
      </form>

      {/* Return History List */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-white">
          Riwayat Pengembalian Freezer ({data.freezer_returns.length})
        </h3>
        {data.freezer_returns.length === 0 ? (
          <p className="text-xs text-slate-400">Belum ada berita acara pengembalian.</p>
        ) : (
          <div className="divide-y divide-white/10 rounded-2xl border border-sky-400/20 bg-[#111B2E]/90 backdrop-blur-md">
            {data.freezer_returns.map((r) => (
              <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <p className="font-mono font-bold text-cyan-300">
                    {r.nomorDokumen} · {formatDateId(r.tanggalPengembalian)}
                  </p>
                  <p className="text-sm font-bold text-white">
                    {r.kodeUnit} ({r.namaUnit}) — {r.customerNama}
                  </p>
                  <p className="text-slate-300">
                    Kondisi: <strong className="text-white">{r.kondisiKembali}</strong> → Status Unit:{' '}
                    <strong className="text-cyan-300">{r.statusUnitBaru}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={downloadingReturnId !== null}
                    onClick={() => {
                      if (autoOpenPdf) {
                        setPdfPreviewDoc({
                          title: `Bukti Pengembalian — ${r.nomorDokumen}`,
                          fileName: `Bukti_Pengembalian_${r.nomorDokumen.replace(/\//g, '-')}.pdf`,
                          generate: async () => {
                            const cleanRet = await prepareTransparentReturnSignatures(
                              r,
                              settings.officerSignature
                            );
                            return generateReturnPdfPreview({ ret: cleanRet, settings });
                          },
                        });
                        return;
                      }
                      setDownloadingReturnId(r.id);
                      requestAnimationFrame(() => {
                        setTimeout(async () => {
                          try {
                            const cleanRet = await prepareTransparentReturnSignatures(
                              r,
                              settings.officerSignature
                            );
                            generateReturnPdf({ ret: cleanRet, settings, mode: 'download' });
                            notify('PDF Bukti Pengembalian berhasil diunduh.', 'success');
                          } catch {
                            notify('Gagal membuat PDF Bukti Pengembalian.', 'error');
                          } finally {
                            setDownloadingReturnId(null);
                          }
                        }, 40);
                      });
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-500 whitespace-nowrap disabled:opacity-60"
                  >
                    {downloadingReturnId === r.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : autoOpenPdf ? (
                      <Eye className="w-4 h-4" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    {downloadingReturnId === r.id
                      ? 'Menyiapkan...'
                      : autoOpenPdf
                      ? 'Buka PDF Bukti'
                      : 'Unduh PDF Bukti'}
                  </button>
                  {autoOpenPdf && (
                    <button
                      type="button"
                      disabled={downloadingReturnId !== null}
                      onClick={() => {
                        setDownloadingReturnId(r.id);
                        requestAnimationFrame(() => {
                          setTimeout(async () => {
                            try {
                              const cleanRet = await prepareTransparentReturnSignatures(
                                r,
                                settings.officerSignature
                              );
                              generateReturnPdf({ ret: cleanRet, settings, mode: 'download' });
                              notify('PDF Bukti Pengembalian berhasil diunduh.', 'success');
                            } catch {
                              notify('Gagal membuat PDF Bukti Pengembalian.', 'error');
                            } finally {
                              setDownloadingReturnId(null);
                            }
                          }, 40);
                        });
                      }}
                      className="min-h-[40px] px-3.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 text-cyan-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-cyan-500/25 whitespace-nowrap disabled:opacity-60"
                    >
                      <Download className="w-4 h-4" />
                      Unduh
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <PdfPreviewModal doc={pdfPreviewDoc} onClose={() => setPdfPreviewDoc(null)} />
    </div>
  );
};
