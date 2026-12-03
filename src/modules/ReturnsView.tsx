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

export const ReturnsView: React.FC = () => {
  const { user, data, settings, upsertRecord, notify } = useApp();

  const [transactionId, setTransactionId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [tanggalPengembalian, setTanggalPengembalian] = useState(todayIsoDate());
  const [kondisiKembali, setKondisiKembali] = useState<ReturnCondition>('Baik / Normal');
  const [statusUnitBaru, setStatusUnitBaru] = useState<'Tersedia' | 'Dalam Perbaikan'>('Tersedia');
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
    if (cond === 'Rusak ringan' || cond === 'Rusak berat' || cond === 'Perlu pemeriksaan teknisi') {
      setStatusUnitBaru('Dalam Perbaikan');
    } else {
      setStatusUnitBaru('Tersedia');
    }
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

      // Update unit status automatically -> 'Tersedia' or 'Dalam Perbaikan'
      const unitDoc = data.freezer_units.find((u) => u.id === item.unitId);
      if (unitDoc) {
        await upsertRecord('freezer_units', {
          ...unitDoc,
          statusUnit: statusUnitBaru,
          kondisiUnit: kondisiKembali,
          lokasiUnit: statusUnitBaru === 'Tersedia' ? 'Gudang Solo' : 'Workshop Perbaikan',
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
        <h2 className="text-lg font-bold text-[#172B4D] flex items-center gap-2">
          <RotateCcw className="w-5 h-5 text-[#0284C7]" />
          Serah Terima Pengembalian Freezer
        </h2>
        <p className="text-xs text-slate-500">
          Otomatis menerbitkan nomor RET/SAF/YYYY/XXXX, memperbarui status unit &amp; transaksi, serta PDF Bukti Pengembalian.
        </p>
      </div>

      <form
        onSubmit={handleSubmitReturn}
        className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#172B4D] mb-1">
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
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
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
            <label className="block text-xs font-semibold text-[#172B4D] mb-1">Unit Dikembalikan *</label>
            <select
              required
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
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
            <label className="block text-xs font-semibold text-[#172B4D] mb-1">Tanggal Pengembalian</label>
            <input
              type="date"
              value={tanggalPengembalian}
              onChange={(e) => setTanggalPengembalian(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#172B4D] mb-1">Nama Petugas Penerima</label>
            <input
              value={namaPetugas}
              onChange={(e) => setNamaPetugas(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        {/* Condition Checklist */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-[#0A2540]">Checklist Kondisi Unit Saat Kembali</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {RETURN_CONDITIONS.map((cond) => (
              <button
                key={cond}
                type="button"
                onClick={() => handleConditionChange(cond)}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold text-left transition-colors ${
                  kondisiKembali === cond
                    ? 'border-[#0284C7] bg-sky-50 text-[#0A2540]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {cond}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#172B4D] mb-1">
              Status Unit Otomatis Setelah Kembali
            </label>
            <select
              value={statusUnitBaru}
              onChange={(e) => setStatusUnitBaru(e.target.value as 'Tersedia' | 'Dalam Perbaikan')}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="Tersedia">Tersedia (Siap Disewakan Kembali)</option>
              <option value="Dalam Perbaikan">Dalam Perbaikan (Perlu Servis/Teknisi)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#172B4D] mb-1">Catatan Pemeriksaan</label>
            <input
              value={catatanKondisi}
              onChange={(e) => setCatatanKondisi(e.target.value)}
              placeholder="Kelengkapan keranjang, kunci, karet pintu, kompresor..."
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-bold text-[#0A2540]">4 Slot Foto Dokumentasi Pengembalian</h4>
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
            className="min-h-[44px] px-5 rounded-xl bg-[#0284C7] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#0369A1] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Memproses...' : 'Simpan Berita Acara Pengembalian'}
          </button>
        </div>
      </form>

      {/* Return History List */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-[#172B4D]">
          Riwayat Pengembalian Freezer ({data.freezer_returns.length})
        </h3>
        {data.freezer_returns.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada berita acara pengembalian.</p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {data.freezer_returns.map((r) => (
              <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <p className="font-mono font-bold text-[#0A2540]">
                    {r.nomorDokumen} · {formatDateId(r.tanggalPengembalian)}
                  </p>
                  <p className="text-sm font-bold text-[#172B4D]">
                    {r.kodeUnit} ({r.namaUnit}) — {r.customerNama}
                  </p>
                  <p className="text-slate-600">
                    Kondisi: <strong>{r.kondisiKembali}</strong> → Status Unit: <strong>{r.statusUnitBaru}</strong>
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
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0369A1] whitespace-nowrap disabled:opacity-60"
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
                      className="min-h-[40px] px-3.5 rounded-xl border border-[#0284C7] text-[#0284C7] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-50 whitespace-nowrap disabled:opacity-60"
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
