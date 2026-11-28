import React, { useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  Cloud,
  CreditCard,
  DatabaseBackup,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  LogOut,
  Maximize2,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  Type,
  Upload,
  Plus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { BankAccountInfo, CompanySettings } from '../types';
import { createDefaultSettings } from '../services/syncEngine';
import { generateSamplePdf, generateSamplePdfPreview } from '../utils/pdfGenerator';
import {
  createBackupArchive,
  detectCustomerDuplicates,
  detectUnitDuplicates,
  exportRowsToSpreadsheet,
  parseAndVerifyBackupFile,
  parseSpreadsheetFile,
} from '../utils/excelBackup';
import {
  formatDateId,
  generateCustomerCode,
  generateId,
  sendBrowserNotification,
} from '../utils/format';
import { SignaturePad } from '../components/SignaturePad';
import { PhotoUploader } from '../components/PhotoUploader';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { PdfPreviewModal, type PdfPreviewDoc } from '../components/PdfPreviewModal';
import { usePdfAutoOpenPreference } from '../utils/pdfAutoOpen';

export const SettingsView: React.FC = () => {
  const {
    user,
    logout,
    data,
    settings,
    saveSettings,
    upsertRecord,
    syncNow,
    syncStatus,
    pendingSyncCount,
    logAudit,
    factoryReset,
    restoreFromBackup,
    notify,
  } = useApp();

  const [form, setForm] = useState<CompanySettings>(settings);
  const [previewDocType, setPreviewDocType] = useState<'invoice' | 'contract'>('invoice');
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<PdfPreviewDoc | null>(null);
  const [downloadingSample, setDownloadingSample] = useState<'invoice' | 'contract' | null>(null);
  const [autoOpenPdf, setAutoOpenPdf] = usePdfAutoOpenPreference();
  const [newClause, setNewClause] = useState('');
  const [newBank, setNewBank] = useState<BankAccountInfo>({
    bankName: '',
    accountNumber: '',
    accountHolder: '',
  });

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const updatePdfTemplate = (patch: Partial<CompanySettings['pdfTemplate']>) => {
    setForm((prev) => ({
      ...prev,
      pdfTemplate: {
        ...prev.pdfTemplate,
        ...patch,
      },
    }));
  };

  const applyMarginPreset = (preset: 'narrow' | 'standard' | 'wide') => {
    const mm = preset === 'narrow' ? 10 : preset === 'wide' ? 20 : 14;
    updatePdfTemplate({
      marginPreset: preset,
      marginMm: mm,
      marginTopMm: mm,
      marginBottomMm: mm,
      marginLeftMm: mm,
      marginRightMm: mm,
    });
  };

  const handleResetPdfTemplate = () => {
    const defaults = createDefaultSettings(user?.uid || 'local').pdfTemplate;
    setForm((prev) => ({
      ...prev,
      pdfTemplate: {
        ...defaults,
        headerTitle: prev.companyName || defaults.headerTitle,
      },
    }));
    notify('Template PDF dikembalikan ke pengaturan default. Klik "Simpan Pengaturan" untuk menerapkan.', 'info');
  };

  // Smart Excel/CSV Import Preview state
  const [importTarget, setImportTarget] = useState<'units' | 'customers'>('units');
  const [importPreview, setImportPreview] = useState<{
    newCount: number;
    dupCount: number;
    newItems: unknown[];
    duplicates: Array<{ incoming: unknown; matchKey: string }>;
  } | null>(null);
  const [updateDuplicates, setUpdateDuplicates] = useState(false);

  // Factory Reset confirmation
  const [resetScope, setResetScope] = useState<'settings' | 'transactions' | 'all'>('settings');
  const [resetConfirmText, setResetConfirmText] = useState('');

  const handleSaveAllSettings = async () => {
    await saveSettings(form);
  };

  const handleSmartImportFile = async (file?: File) => {
    if (!file || !user) return;
    try {
      const rows = await parseSpreadsheetFile(file);
      if (importTarget === 'units') {
        const res = detectUnitDuplicates(rows, data.freezer_units, user.uid, generateId);
        setImportPreview({
          newCount: res.newItems.length,
          dupCount: res.duplicates.length,
          newItems: res.newItems,
          duplicates: res.duplicates,
        });
      } else {
        const res = detectCustomerDuplicates(
          rows,
          data.customers,
          user.uid,
          generateId,
          generateCustomerCode
        );
        setImportPreview({
          newCount: res.newItems.length,
          dupCount: res.duplicates.length,
          newItems: res.newItems,
          duplicates: res.duplicates,
        });
      }
      notify(`File terbaca: ${rows.length} baris dianalisis untuk deteksi duplikat.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.', 'error');
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || !user) return;
    const col = importTarget === 'units' ? 'freezer_units' : 'customers';
    let inserted = 0;
    let updated = 0;

    for (const item of importPreview.newItems) {
      await upsertRecord(col, item as never);
      inserted += 1;
    }
    if (updateDuplicates) {
      for (const dup of importPreview.duplicates) {
        await upsertRecord(col, dup.incoming as never);
        updated += 1;
      }
    }

    await logAudit(
      `IMPORT_${importTarget.toUpperCase()}`,
      `Import ${col}: ${inserted} baru, ${updated} diperbarui, ${
        updateDuplicates ? 0 : importPreview.dupCount
      } duplikat dilewati.`,
      'SUCCESS'
    );
    setImportPreview(null);
    notify(`Import selesai: ${inserted} data baru, ${updated} duplikat diperbarui.`, 'success');
  };

  const handleCreateBackup = async (format: 'json' | 'zip') => {
    if (!user) return;
    try {
      const res = await createBackupArchive(data, format);
      await upsertRecord('backup_metadata', {
        id: generateId('bkp'),
        userId: user.uid,
        fileName: res.fileName,
        format,
        sha256: res.sha256,
        recordCount: res.recordCount,
        sizeBytes: res.sizeBytes,
      });
      await logAudit(
        `BACKUP_${format.toUpperCase()}`,
        `File ${res.fileName} (${res.recordCount} rekaman)`,
        'SUCCESS',
        res.sha256
      );
      notify(`Backup ${format.toUpperCase()} berhasil diunduh (SHA-256 terverifikasi).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat backup.', 'error');
    }
  };

  const handleRestoreFile = async (file?: File) => {
    if (!file) return;
    const verified = await parseAndVerifyBackupFile(file);
    if (!verified.valid || !verified.data) {
      await logAudit('RESTORE_FAILED', verified.error || 'Checksum tidak valid', 'FAILED', verified.checksum);
      notify(verified.error || 'File backup gagal verifikasi SHA-256.', 'error');
      return;
    }
    await restoreFromBackup(verified.data);
    await logAudit('RESTORE_SUCCESS', `Pulihkan dari ${file.name}`, 'SUCCESS', verified.checksum);
  };

  const handleFactoryReset = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'KONFIRMASI RESET') {
      notify('Ketik persis "KONFIRMASI RESET" untuk melanjutkan.', 'error');
      return;
    }
    await factoryReset(resetScope);
    setResetConfirmText('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#172B4D]">Pengaturan &amp; Sinkronisasi</h2>
          <p className="text-xs text-slate-500">
            Profil perusahaan, tanda tangan owner, template PDF A4, import/export, dan backup SHA-256.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSaveAllSettings}
          className="min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#0369A1] whitespace-nowrap shrink-0"
        >
          <Save className="w-4 h-4" />
          Simpan Pengaturan
        </button>
      </div>

      {/* 1. Google Account & Cloud Sync */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
          <Cloud className="w-4 h-4 text-[#0284C7]" />
          Akun Google &amp; Status Cloud Sync
        </h3>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Akun Google'}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-[#0A2540] text-white font-bold flex items-center justify-center shrink-0">
                {(user?.email || 'U')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#172B4D] truncate">{user?.displayName || 'Pengguna'}</p>
              <p className="text-xs text-slate-500 truncate">{user?.email}</p>
              <p className="text-[11px] font-mono text-slate-400">
                Status Sync: {syncStatus.toUpperCase()} · Antrean Offline: {pendingSyncCount}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={syncNow}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-xs font-semibold text-[#172B4D] inline-flex items-center gap-1.5 hover:bg-slate-50"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#0284C7]" />
              Sinkronkan Sekarang
            </button>
            <button
              type="button"
              onClick={logout}
              className="min-h-[42px] px-3.5 rounded-xl border border-red-200 text-xs font-semibold text-red-600 inline-flex items-center gap-1.5 hover:bg-red-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
        <div className="pt-2 border-t border-slate-100">
          <PWAInstallButton />
        </div>
      </section>

      {/* 2. Profil Perusahaan & TTD Permanen Owner */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[#0284C7]" />
          Profil Perusahaan &amp; Tanda Tangan Permanen Owner
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1">Nama Perusahaan</label>
            <input
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Tagline</label>
            <input
              value={form.companyTagline}
              onChange={(e) => setForm({ ...form, companyTagline: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Telepon / WhatsApp Kantor</label>
            <input
              value={form.companyPhone}
              onChange={(e) => setForm({ ...form, companyPhone: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Email Kantor</label>
            <input
              value={form.companyEmail}
              onChange={(e) => setForm({ ...form, companyEmail: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Alamat Kantor / Gudang</label>
            <input
              value={form.companyAddress}
              onChange={(e) => setForm({ ...form, companyAddress: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Nama Owner</label>
            <input
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Jabatan Owner</label>
            <input
              value={form.ownerTitle}
              onChange={(e) => setForm({ ...form, ownerTitle: e.target.value })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        <PhotoUploader
          labels={['Logo Perusahaan (Untuk Header & PDF)']}
          values={[form.companyLogo]}
          onChange={([logo]) => setForm({ ...form, companyLogo: logo || '' })}
          entityType="company_settings"
          entityId="logo"
        />

        <SignaturePad
          label="Tanda Tangan Permanen Owner (Otomatis Disematkan ke Invoice & Perjanjian PDF)"
          value={form.ownerSignature}
          onChange={(sig) => setForm({ ...form, ownerSignature: sig })}
          height={130}
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Lebar TTD ({form.ownerSigWidth}mm)</label>
            <input
              type="range"
              min={20}
              max={65}
              value={form.ownerSigWidth}
              onChange={(e) => setForm({ ...form, ownerSigWidth: Number(e.target.value) })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Tinggi TTD ({form.ownerSigHeight}mm)</label>
            <input
              type="range"
              min={10}
              max={35}
              value={form.ownerSigHeight}
              onChange={(e) => setForm({ ...form, ownerSigHeight: Number(e.target.value) })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Offset X ({form.ownerSigOffsetX}mm)</label>
            <input
              type="range"
              min={-15}
              max={15}
              value={form.ownerSigOffsetX}
              onChange={(e) => setForm({ ...form, ownerSigOffsetX: Number(e.target.value) })}
              className="w-full"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Offset Y ({form.ownerSigOffsetY}mm)</label>
            <input
              type="range"
              min={-10}
              max={10}
              value={form.ownerSigOffsetY}
              onChange={(e) => setForm({ ...form, ownerSigOffsetY: Number(e.target.value) })}
              className="w-full"
            />
          </div>
        </div>
      </section>

      {/* 3. Pengaturan Tampilan */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
          <Palette className="w-4 h-4 text-[#0284C7]" />
          Pengaturan Tampilan &amp; Tema
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { id: 'blue-ocean', label: 'Blue Ocean Navy', swatch: '#0284C7' },
            { id: 'emerald-mint', label: 'Emerald Cold', swatch: '#059669' },
            { id: 'slate-graphite', label: 'Slate Graphite', swatch: '#334155' },
            { id: 'royal-indigo', label: 'Royal Indigo', swatch: '#4F46E5' },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setForm({ ...form, themePreset: preset.id as CompanySettings['themePreset'] })}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                form.themePreset === preset.id
                  ? 'border-[#0284C7] bg-sky-50 text-[#0A2540]'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: preset.swatch }} />
              <span className="truncate">{preset.label}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Tipografi Utama</label>
            <select
              value={form.fontFamily}
              onChange={(e) =>
                setForm({ ...form, fontFamily: e.target.value as CompanySettings['fontFamily'] })
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="Plus Jakarta Sans">Plus Jakarta Sans (Default)</option>
              <option value="System Sans">System Sans</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Warna Latar Belakang Custom</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={form.customBgColor || '#F8FAFC'}
                onChange={(e) => setForm({ ...form, customBgColor: e.target.value })}
                className="h-11 w-14 rounded-lg border border-slate-300 p-1 bg-white cursor-pointer"
              />
              <input
                value={form.customBgColor}
                onChange={(e) => setForm({ ...form, customBgColor: e.target.value })}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-mono"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 4. Poin Surat Perjanjian Sewa & Customize Template PDF */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#0284C7]" />
          Poin Surat Perjanjian &amp; Kustomisasi Template PDF A4
        </h3>

        <div className="space-y-2">
          <label className="block text-xs font-semibold">Daftar Pasal / Poin Perjanjian Sewa</label>
          <div className="space-y-2">
            {(form.contractClauses || []).map((clause, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <span className="text-xs font-mono font-bold text-slate-400 pt-2.5 w-5">{idx + 1}.</span>
                <textarea
                  rows={2}
                  value={clause}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      contractClauses: form.contractClauses.map((c, i) => (i === idx ? e.target.value : c)),
                    })
                  }
                  className="flex-1 p-2.5 rounded-xl border border-slate-300 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      contractClauses: form.contractClauses.filter((_, i) => i !== idx),
                    })
                  }
                  className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 text-red-500 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={newClause}
              onChange={(e) => setNewClause(e.target.value)}
              placeholder="Tambah poin perjanjian baru..."
              className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                if (!newClause.trim()) return;
                setForm({ ...form, contractClauses: [...(form.contractClauses || []), newClause.trim()] });
                setNewClause('');
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0A2540] text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
          </div>
        </div>

        {/* A. Judul Dokumen, Footer & Elemen Tampilan */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-[#0A2540]">Identitas Header, Footer &amp; Opsi Elemen PDF</h4>
              <p className="text-[11px] text-slate-500">
                Berlaku untuk dokumen Invoice Sewa dan Surat Perjanjian Sewa Freezer (A4).
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetPdfTemplate}
              className="min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Judul Kop / Header Invoice</label>
              <input
                value={form.pdfTemplate.headerTitle}
                onChange={(e) => updatePdfTemplate({ headerTitle: e.target.value })}
                placeholder="SEWAin Aja Freezer SOC"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Judul Surat Perjanjian Sewa</label>
              <input
                value={form.pdfTemplate.contractTitle || 'SURAT PERJANJIAN SEWA FREEZER'}
                onChange={(e) => updatePdfTemplate({ contractTitle: e.target.value })}
                placeholder="SURAT PERJANJIAN SEWA FREEZER"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Catatan Kaki (Footer Semua Halaman PDF)</label>
              <input
                value={form.pdfTemplate.footerNote}
                onChange={(e) => updatePdfTemplate({ footerNote: e.target.value })}
                placeholder="Terima kasih telah mempercayakan kebutuhan freezer Anda..."
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs pt-1">
            <label className="inline-flex items-center gap-2 min-h-[36px] cursor-pointer">
              <input
                type="checkbox"
                checked={form.pdfTemplate.showLogo}
                onChange={(e) => updatePdfTemplate({ showLogo: e.target.checked })}
                className="w-4 h-4 accent-[#0284C7]"
              />
              Tampilkan Logo Perusahaan di Header PDF
            </label>
            <label className="inline-flex items-center gap-2 min-h-[36px] cursor-pointer">
              <input
                type="checkbox"
                checked={form.pdfTemplate.showQris}
                onChange={(e) => updatePdfTemplate({ showQris: e.target.checked })}
                className="w-4 h-4 accent-[#0284C7]"
              />
              Tampilkan QRIS Pembayaran di Invoice PDF
            </label>
          </div>
        </div>

        {/* B. Pengaturan Font & Tipografi PDF */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
            <Type className="w-3.5 h-3.5 text-[#0284C7]" />
            Pengaturan Font &amp; Ukuran Teks PDF
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              {
                id: 'helvetica' as const,
                name: 'Helvetica',
                desc: 'Modern Sans-Serif · Bersih & rapi',
                sampleClass: 'font-sans',
              },
              {
                id: 'times' as const,
                name: 'Times Roman',
                desc: 'Formal Serif · Ideal untuk perjanjian',
                sampleClass: 'font-serif',
              },
              {
                id: 'courier' as const,
                name: 'Courier',
                desc: 'Monospace · Gaya struk / teknis',
                sampleClass: 'font-mono',
              },
            ].map((f) => {
              const active = (form.pdfTemplate.fontFamily || 'helvetica') === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updatePdfTemplate({ fontFamily: f.id })}
                  className={`min-h-[58px] p-3 rounded-xl border text-left transition-colors ${
                    active
                      ? 'border-[#0284C7] bg-sky-50 text-[#0A2540]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <p className={`text-sm font-bold ${f.sampleClass}`}>{f.name}</p>
                  <p className="text-[11px] text-slate-500">{f.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-[#172B4D]">Ukuran Font Dasar Dokumen</span>
                <span className="font-mono font-bold text-[#0284C7]">{form.pdfTemplate.fontSizePt} pt</span>
              </div>
              <input
                type="range"
                min={8}
                max={13}
                step={0.5}
                value={form.pdfTemplate.fontSizePt}
                onChange={(e) => updatePdfTemplate({ fontSizePt: Number(e.target.value) || 10 })}
                className="w-full accent-[#0284C7]"
              />
              <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                <span>8 pt (Padat)</span>
                <span>10 pt (Standar)</span>
                <span>13 pt (Besar)</span>
              </div>
            </div>
          </div>
        </div>

        {/* C. Pengaturan Warna Teks, Header & Aksen PDF */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div>
            <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-[#0284C7]" />
              Warna Teks, Header &amp; Aksen Dokumen
            </h4>
            <p className="text-[11px] text-slate-500">
              Pilih palet profesional siap pakai atau sesuaikan warna teks isi, footer, header banner, dan garis aksen.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              {
                label: 'Navy Eksekutif',
                headerBgColor: '#0A2540',
                headerTextColor: '#FFFFFF',
                accentColor: '#0284C7',
                textColor: '#172B4D',
                mutedTextColor: '#64748B',
              },
              {
                label: 'Emerald Korporat',
                headerBgColor: '#064E3B',
                headerTextColor: '#FFFFFF',
                accentColor: '#059669',
                textColor: '#1E293B',
                mutedTextColor: '#64748B',
              },
              {
                label: 'Charcoal Klasik',
                headerBgColor: '#1E293B',
                headerTextColor: '#FFFFFF',
                accentColor: '#475569',
                textColor: '#0F172A',
                mutedTextColor: '#64748B',
              },
              {
                label: 'Royal Indigo',
                headerBgColor: '#1E1B4B',
                headerTextColor: '#FFFFFF',
                accentColor: '#4F46E5',
                textColor: '#1E293B',
                mutedTextColor: '#64748B',
              },
            ].map((pal) => {
              const isSelected =
                (form.pdfTemplate.headerBgColor || '#0A2540').toUpperCase() === pal.headerBgColor &&
                (form.pdfTemplate.accentColor || '#0284C7').toUpperCase() === pal.accentColor;
              return (
                <button
                  key={pal.label}
                  type="button"
                  onClick={() =>
                    updatePdfTemplate({
                      headerBgColor: pal.headerBgColor,
                      headerTextColor: pal.headerTextColor,
                      accentColor: pal.accentColor,
                      textColor: pal.textColor,
                      mutedTextColor: pal.mutedTextColor,
                    })
                  }
                  className={`min-h-[44px] px-2.5 rounded-xl border text-[11px] font-semibold flex items-center gap-2 ${
                    isSelected
                      ? 'border-[#0284C7] bg-sky-50 text-[#0A2540]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center -space-x-1 shrink-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white"
                      style={{ backgroundColor: pal.headerBgColor }}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white"
                      style={{ backgroundColor: pal.accentColor }}
                    />
                  </span>
                  <span className="truncate">{pal.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { key: 'textColor' as const, label: 'Warna Teks Utama', fallback: '#172B4D' },
              { key: 'mutedTextColor' as const, label: 'Warna Teks Sekunder / Footer', fallback: '#64748B' },
              { key: 'headerBgColor' as const, label: 'Warna Header / Judul Utama', fallback: '#0A2540' },
              { key: 'headerTextColor' as const, label: 'Warna Teks Banner Header', fallback: '#FFFFFF' },
              { key: 'accentColor' as const, label: 'Warna Aksen & Garis Tabel', fallback: '#0284C7' },
            ].map((item) => {
              const currentVal = form.pdfTemplate[item.key] || item.fallback;
              return (
                <div key={item.key}>
                  <label className="block text-[11px] font-semibold mb-1 text-slate-700">{item.label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={currentVal}
                      onChange={(e) => updatePdfTemplate({ [item.key]: e.target.value })}
                      className="h-11 w-12 rounded-lg border border-slate-300 p-1 bg-white cursor-pointer shrink-0"
                    />
                    <input
                      value={currentVal}
                      onChange={(e) => updatePdfTemplate({ [item.key]: e.target.value })}
                      className="flex-1 min-w-0 min-h-[44px] px-2.5 rounded-xl border border-slate-300 text-xs font-mono uppercase"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* D. Opsi Margin Halaman A4 (mm) */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div>
            <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
              <Maximize2 className="w-3.5 h-3.5 text-[#0284C7]" />
              Opsi Margin Halaman A4 (milimeter)
            </h4>
            <p className="text-[11px] text-slate-500">
              Atur ruang tepi kertas A4 menggunakan preset cepat atau kustomisasi terpisah untuk sisi atas, bawah, kiri, dan kanan (8–35 mm).
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: 'narrow' as const, label: 'Sempit (10 mm)' },
              { id: 'standard' as const, label: 'Standar (14 mm)' },
              { id: 'wide' as const, label: 'Lebar (20 mm)' },
              { id: 'custom' as const, label: 'Kustom' },
            ].map((p) => {
              const active = (form.pdfTemplate.marginPreset || 'standard') === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (p.id === 'custom') {
                      updatePdfTemplate({ marginPreset: 'custom' });
                    } else {
                      applyMarginPreset(p.id);
                    }
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold ${
                    active
                      ? 'border-[#0284C7] bg-sky-50 text-[#0A2540]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { key: 'marginTopMm' as const, label: 'Margin Atas (mm)' },
              { key: 'marginBottomMm' as const, label: 'Margin Bawah (mm)' },
              { key: 'marginLeftMm' as const, label: 'Margin Kiri (mm)' },
              { key: 'marginRightMm' as const, label: 'Margin Kanan (mm)' },
            ].map((m) => {
              const val = form.pdfTemplate[m.key] ?? form.pdfTemplate.marginMm ?? 14;
              return (
                <div key={m.key}>
                  <label className="block text-[11px] font-semibold mb-1 text-slate-700">{m.label}</label>
                  <input
                    type="number"
                    min={8}
                    max={35}
                    value={val}
                    onChange={(e) => {
                      const num = Math.min(35, Math.max(8, Number(e.target.value) || 14));
                      updatePdfTemplate({
                        [m.key]: num,
                        marginPreset: 'custom',
                        marginMm: m.key === 'marginLeftMm' ? num : form.pdfTemplate.marginMm,
                      });
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* E. Customize Background PDF */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div>
            <h4 className="text-xs font-bold text-[#0A2540]">Kustomisasi Background &amp; Watermark PDF</h4>
            <p className="text-[11px] text-slate-500">
              Pilih warna kertas latar belakang atau unggah gambar kop / watermark untuk seluruh halaman PDF A4.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <label className="block text-xs font-semibold">Warna Background Halaman PDF</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.pdfTemplate.backgroundColor || '#FFFFFF'}
                  onChange={(e) => updatePdfTemplate({ backgroundColor: e.target.value })}
                  className="h-11 w-14 rounded-lg border border-slate-300 p-1 bg-white cursor-pointer"
                />
                <input
                  value={form.pdfTemplate.backgroundColor || '#FFFFFF'}
                  onChange={(e) => updatePdfTemplate({ backgroundColor: e.target.value })}
                  className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-mono uppercase"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { hex: '#FFFFFF', label: 'Putih Bersih' },
                  { hex: '#F0F9FF', label: 'Ice Blue' },
                  { hex: '#FFFBEB', label: 'Warm Cream' },
                  { hex: '#F8FAFC', label: 'Slate Soft' },
                ].map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => updatePdfTemplate({ backgroundColor: sw.hex })}
                    className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                      (form.pdfTemplate.backgroundColor || '#FFFFFF').toUpperCase() === sw.hex
                        ? 'border-[#0284C7] bg-sky-50 text-[#0A2540]'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-slate-300"
                      style={{ backgroundColor: sw.hex }}
                    />
                    {sw.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <PhotoUploader
                labels={['Gambar Background / Watermark PDF (Opsional)']}
                values={[form.pdfTemplate.backgroundImage || '']}
                onChange={([img]) => updatePdfTemplate({ backgroundImage: img || '' })}
                entityType="company_settings"
                entityId="pdf_bg"
                maxBytes={150000}
              />
              {form.pdfTemplate.backgroundImage && (
                <div className="space-y-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1.5 text-slate-700">Mode Gambar Background</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'cover' as const, label: 'Penuh Halaman' },
                        { id: 'watermark' as const, label: 'Watermark Tengah' },
                      ].map((modeOpt) => {
                        const active = (form.pdfTemplate.backgroundFit || 'cover') === modeOpt.id;
                        return (
                          <button
                            key={modeOpt.id}
                            type="button"
                            onClick={() => updatePdfTemplate({ backgroundFit: modeOpt.id })}
                            className={`min-h-[38px] px-2.5 rounded-lg border text-[11px] font-semibold ${
                              active
                                ? 'border-[#0284C7] bg-sky-50 text-[#0A2540]'
                                : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            {modeOpt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1 text-slate-700">
                      Transparansi / Opasitas ({Math.round((form.pdfTemplate.backgroundOpacity ?? 0.15) * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={form.pdfTemplate.backgroundOpacity ?? 0.15}
                      onChange={(e) => updatePdfTemplate({ backgroundOpacity: Number(e.target.value) })}
                      className="w-full accent-[#0284C7]"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* F. Live Interactive A4 Preview (Invoice & Surat Perjanjian) */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#0A2540]">Live Preview Template PDF (A4)</p>
              <p className="text-[11px] text-slate-500">
                Pratinjau langsung margin, font, warna teks, header, dan background sebelum mencetak.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setPreviewDocType('invoice')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  previewDocType === 'invoice'
                    ? 'bg-[#0A2540] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Invoice Sewa
              </button>
              <button
                type="button"
                onClick={() => setPreviewDocType('contract')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  previewDocType === 'contract'
                    ? 'bg-[#0A2540] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Surat Perjanjian
              </button>
            </div>
          </div>

          {(() => {
            const tpl = form.pdfTemplate;
            const previewFontClass =
              tpl.fontFamily === 'times'
                ? 'font-serif'
                : tpl.fontFamily === 'courier'
                  ? 'font-mono'
                  : 'font-sans';
            const padT = Math.max(8, Math.round((tpl.marginTopMm ?? tpl.marginMm ?? 14) * 1.1));
            const padB = Math.max(8, Math.round((tpl.marginBottomMm ?? tpl.marginMm ?? 14) * 1.1));
            const padL = Math.max(8, Math.round((tpl.marginLeftMm ?? tpl.marginMm ?? 14) * 1.1));
            const padR = Math.max(8, Math.round((tpl.marginRightMm ?? tpl.marginMm ?? 14) * 1.1));
            const headerBg = tpl.headerBgColor || '#0A2540';
            const headerText = tpl.headerTextColor || '#FFFFFF';
            const accent = tpl.accentColor || '#0284C7';
            const bodyText = tpl.textColor || '#172B4D';
            const mutedText = tpl.mutedTextColor || '#64748B';
            const fontScale = Math.max(9, Math.min(13, tpl.fontSizePt || 10));

            return (
              <div
                className={`relative border border-slate-300 rounded-lg shadow-sm overflow-hidden transition-all ${previewFontClass}`}
                style={{
                  paddingTop: `${padT}px`,
                  paddingBottom: `${padB}px`,
                  paddingLeft: `${padL}px`,
                  paddingRight: `${padR}px`,
                  backgroundColor: tpl.backgroundColor || '#FFFFFF',
                  color: bodyText,
                  fontSize: `${fontScale}px`,
                }}
              >
                {tpl.backgroundImage && (
                  <img
                    src={tpl.backgroundImage}
                    alt="Background PDF"
                    className={`absolute pointer-events-none ${
                      tpl.backgroundFit === 'watermark'
                        ? 'inset-0 m-auto w-36 h-36 object-contain'
                        : 'inset-0 w-full h-full object-cover'
                    }`}
                    style={{ opacity: tpl.backgroundOpacity ?? 0.15 }}
                  />
                )}

                <div className="relative z-10 space-y-3">
                  {previewDocType === 'invoice' ? (
                    <>
                      <div
                        className="rounded overflow-hidden"
                        style={{ backgroundColor: headerBg, color: headerText }}
                      >
                        <div className="p-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {tpl.showLogo && form.companyLogo && (
                              <img
                                src={form.companyLogo}
                                alt="Logo"
                                className="w-9 h-9 rounded object-cover bg-white shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <p
                                className="font-bold truncate"
                                style={{ fontSize: `${fontScale + 2.5}px` }}
                              >
                                {tpl.headerTitle || form.companyName}
                              </p>
                              <p className="text-[10px] opacity-85 truncate">
                                {form.companyAddress} | {form.companyPhone}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-bold" style={{ fontSize: `${fontScale + 1.5}px` }}>
                              INVOICE SEWA
                            </p>
                            <p className="text-[10px] opacity-90">INV/SAF/2026/0001</p>
                          </div>
                        </div>
                        <div className="h-1 w-full" style={{ backgroundColor: accent }} />
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <div>
                          <p className="font-bold" style={{ color: headerBg }}>Kepada Yth:</p>
                          <p>Nama: Budi Santoso</p>
                          <p>Lokasi: Jl. Adi Sucipto, Solo</p>
                        </div>
                        <div>
                          <p className="font-bold" style={{ color: headerBg }}>Detail Transaksi:</p>
                          <p>Periode: 30 Hari</p>
                          <p>Status Bayar: Lunas</p>
                        </div>
                      </div>

                      <div className="rounded border overflow-hidden" style={{ borderColor: accent }}>
                        <div
                          className="grid grid-cols-4 px-2 py-1.5 font-bold bg-slate-100/90 text-[10px]"
                          style={{ color: headerBg }}
                        >
                          <span className="col-span-2">Unit Freezer</span>
                          <span>Durasi</span>
                          <span className="text-right">Harga</span>
                        </div>
                        <div className="grid grid-cols-4 px-2 py-1.5 border-t border-slate-200 bg-white/75 text-[10px]">
                          <span className="col-span-2 truncate">FRZ-CF-001 · Chest Freezer 300L</span>
                          <span>30 hr</span>
                          <span className="text-right font-semibold">Rp 350.000</span>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <div className="w-48 space-y-0.5 text-[10px]">
                          <div className="flex justify-between">
                            <span>Subtotal Sewa</span>
                            <span>Rp 350.000</span>
                          </div>
                          <div
                            className="flex justify-between font-bold pt-1 border-t"
                            style={{ borderColor: accent, color: accent }}
                          >
                            <span>TOTAL TAGIHAN</span>
                            <span>Rp 475.000</span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-center space-y-1">
                        <div className="flex items-center justify-center gap-2">
                          {tpl.showLogo && form.companyLogo && (
                            <img
                              src={form.companyLogo}
                              alt="Logo"
                              className="w-8 h-8 rounded object-cover border border-slate-200 bg-white"
                            />
                          )}
                          <div>
                            <p
                              className="font-bold tracking-wide"
                              style={{ color: headerBg, fontSize: `${fontScale + 2.5}px` }}
                            >
                              {tpl.contractTitle || 'SURAT PERJANJIAN SEWA FREEZER'}
                            </p>
                            <p className="text-[10px]" style={{ color: mutedText }}>
                              {tpl.headerTitle || form.companyName} — No. Ref: INV/SAF/2026/0001
                            </p>
                          </div>
                        </div>
                        <div className="pt-1 space-y-0.5">
                          <div className="h-[2px] w-full" style={{ backgroundColor: accent }} />
                          <div className="h-[1px] w-full" style={{ backgroundColor: headerBg }} />
                        </div>
                      </div>

                      <div className="space-y-2 text-[10px] leading-relaxed">
                        <p>Pada hari ini, yang bertanda tangan di bawah ini:</p>
                        <div>
                          <p className="font-bold" style={{ color: headerBg }}>PIHAK PERTAMA (Pemilik):</p>
                          <p className="pl-2">{form.companyName} ({form.ownerName})</p>
                        </div>
                        <div>
                          <p className="font-bold" style={{ color: headerBg }}>PIHAK KEDUA (Penyewa):</p>
                          <p className="pl-2">Budi Santoso · NIK 3372011205880001</p>
                        </div>
                        <div>
                          <p className="font-bold" style={{ color: headerBg }}>PASAL &amp; KETENTUAN PERJANJIAN:</p>
                          <p className="pl-2 line-clamp-2">
                            1. {(form.contractClauses || [])[0] || 'Penyewa wajib menjaga kebersihan dan keamanan unit freezer.'}
                          </p>
                        </div>
                      </div>
                    </>
                  )}

                  <div
                    className="pt-2 border-t border-slate-200 text-center text-[9px]"
                    style={{ color: mutedText }}
                  >
                    {tpl.footerNote || 'SEWAin Aja Freezer SOC — Solo Raya'}
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="space-y-1">
              <p className="text-[11px] text-slate-500">
                Margin aktif: Atas {form.pdfTemplate.marginTopMm ?? form.pdfTemplate.marginMm}mm · Bawah{' '}
                {form.pdfTemplate.marginBottomMm ?? form.pdfTemplate.marginMm}mm · Kiri{' '}
                {form.pdfTemplate.marginLeftMm ?? form.pdfTemplate.marginMm}mm · Kanan{' '}
                {form.pdfTemplate.marginRightMm ?? form.pdfTemplate.marginMm}mm
              </p>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172B4D] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoOpenPdf}
                  onChange={(e) => setAutoOpenPdf(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0284C7]"
                />
                Auto-Buka PDF otomatis saat membuat Invoice / Surat Perjanjian (Blob Preview)
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={downloadingSample !== null}
                onClick={() => {
                  const docKind = previewDocType;
                  const formSnapshot = form;
                  setPdfPreviewDoc({
                    title:
                      docKind === 'invoice'
                        ? 'Pratinjau Contoh PDF Invoice (A4)'
                        : 'Pratinjau Contoh Surat Perjanjian (A4)',
                    fileName:
                      docKind === 'invoice'
                        ? 'Contoh_Invoice_A4.pdf'
                        : 'Contoh_Perjanjian_Sewa_A4.pdf',
                    generate: () => generateSamplePdfPreview(docKind, formSnapshot),
                  });
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0369A1] disabled:opacity-60"
              >
                <Eye className="w-3.5 h-3.5" />
                Pratinjau PDF {previewDocType === 'invoice' ? 'Invoice' : 'Perjanjian'}
              </button>
              <button
                type="button"
                disabled={downloadingSample !== null}
                onClick={() => {
                  setDownloadingSample('invoice');
                  requestAnimationFrame(() => {
                    setTimeout(() => {
                      try {
                        generateSamplePdf('invoice', form, 'download');
                        notify('Contoh PDF Invoice berhasil diunduh.', 'success');
                      } catch {
                        notify('Gagal membuat contoh PDF Invoice.', 'error');
                      } finally {
                        setDownloadingSample(null);
                      }
                    }, 40);
                  });
                }}
                className="min-h-[40px] px-3 rounded-xl border border-[#0284C7] bg-white text-[#0284C7] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-50 disabled:opacity-60"
              >
                {downloadingSample === 'invoice' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {downloadingSample === 'invoice' ? 'Membuat Invoice...' : 'Unduh Contoh Invoice'}
              </button>
              <button
                type="button"
                disabled={downloadingSample !== null}
                onClick={() => {
                  setDownloadingSample('contract');
                  requestAnimationFrame(() => {
                    setTimeout(() => {
                      try {
                        generateSamplePdf('contract', form, 'download');
                        notify('Contoh PDF Surat Perjanjian berhasil diunduh.', 'success');
                      } catch {
                        notify('Gagal membuat contoh PDF Surat Perjanjian.', 'error');
                      } finally {
                        setDownloadingSample(null);
                      }
                    }, 40);
                  });
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[#0A2540] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0284C7] disabled:opacity-60"
              >
                {downloadingSample === 'contract' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {downloadingSample === 'contract' ? 'Membuat Perjanjian...' : 'Unduh Contoh Perjanjian'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Metode Pembayaran (Bank, QRIS, Tunai) */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#0284C7]" />
          Metode Pembayaran (Bank, QRIS &amp; Tunai)
        </h3>
        <div className="space-y-2">
          {(form.paymentMethods.banks || []).map((b, i) => (
            <div key={i} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
              <div>
                <p className="font-bold text-[#172B4D]">{b.bankName} — <span className="font-mono">{b.accountNumber}</span></p>
                <p className="text-slate-500">a.n {b.accountHolder}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    paymentMethods: {
                      ...form.paymentMethods,
                      banks: form.paymentMethods.banks.filter((_, idx) => idx !== i),
                    },
                  })
                }
                className="text-red-500 font-semibold"
              >
                Hapus
              </button>
            </div>
          ))}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              value={newBank.bankName}
              onChange={(e) => setNewBank({ ...newBank, bankName: e.target.value })}
              placeholder="Nama Bank (BCA/BRI)"
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
            />
            <input
              value={newBank.accountNumber}
              onChange={(e) => setNewBank({ ...newBank, accountNumber: e.target.value })}
              placeholder="No. Rekening"
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-mono"
            />
            <input
              value={newBank.accountHolder}
              onChange={(e) => setNewBank({ ...newBank, accountHolder: e.target.value })}
              placeholder="Atas Nama"
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                if (!newBank.bankName || !newBank.accountNumber) return;
                setForm({
                  ...form,
                  paymentMethods: {
                    ...form.paymentMethods,
                    banks: [...(form.paymentMethods.banks || []), newBank],
                  },
                });
                setNewBank({ bankName: '', accountNumber: '', accountHolder: '' });
              }}
              className="min-h-[42px] rounded-xl bg-[#0A2540] text-white text-xs font-semibold"
            >
              + Tambah Rekening
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.paymentMethods.cashEnabled}
              onChange={(e) =>
                setForm({
                  ...form,
                  paymentMethods: { ...form.paymentMethods, cashEnabled: e.target.checked },
                })
              }
            />
            Aktifkan Pembayaran Tunai
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.paymentMethods.qrisEnabled}
              onChange={(e) =>
                setForm({
                  ...form,
                  paymentMethods: { ...form.paymentMethods, qrisEnabled: e.target.checked },
                })
              }
            />
            Aktifkan QRIS (Tampil di Invoice PDF)
          </label>
        </div>

        {form.paymentMethods.qrisEnabled && (
          <PhotoUploader
            labels={['Gambar QRIS Pembayaran']}
            values={[form.paymentMethods.qrisImage]}
            onChange={([qr]) =>
              setForm({
                ...form,
                paymentMethods: { ...form.paymentMethods, qrisImage: qr || '' },
              })
            }
          />
        )}
      </section>

      {/* 6. Notifikasi Pintar & Kualitas Kompresi Foto */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#0284C7]" />
            Notifikasi Pintar
          </h3>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={form.notifications.enabled}
              onChange={(e) =>
                setForm({ ...form, notifications: { ...form.notifications, enabled: e.target.checked } })
              }
            />
            Aktifkan pengingat jatuh tempo browser
          </label>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Ingatkan H-{form.notifications.remindDaysBefore} sebelum jatuh tempo
            </label>
            <input
              type="number"
              min={1}
              max={14}
              value={form.notifications.remindDaysBefore}
              onChange={(e) =>
                setForm({
                  ...form,
                  notifications: { ...form.notifications, remindDaysBefore: Number(e.target.value) || 3 },
                })
              }
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-mono"
            />
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await sendBrowserNotification(
                'Tes Notifikasi SEWAin Aja Freezer SOC',
                'Notifikasi pintar aktif untuk jadwal jatuh tempo penyewaan.'
              );
              notify(res.ok ? 'Notifikasi tes berhasil dikirim.' : res.reason || 'Ditolak.', res.ok ? 'success' : 'warning');
            }}
            className="min-h-[40px] px-3.5 rounded-xl border border-[#0284C7] text-[#0284C7] text-xs font-semibold"
          >
            Tes Izin &amp; Notifikasi Browser
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#0284C7]" />
            Kualitas &amp; Kompresi Foto
          </h3>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Dimensi Maksimal ({form.photoCompression.maxDimensionPx} px)
            </label>
            <input
              type="range"
              min={600}
              max={1400}
              step={100}
              value={form.photoCompression.maxDimensionPx}
              onChange={(e) =>
                setForm({
                  ...form,
                  photoCompression: {
                    ...form.photoCompression,
                    maxDimensionPx: Number(e.target.value),
                  },
                })
              }
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Kualitas JPEG ({Math.round(form.photoCompression.quality * 100)}%)
            </label>
            <input
              type="range"
              min={0.4}
              max={0.9}
              step={0.05}
              value={form.photoCompression.quality}
              onChange={(e) =>
                setForm({
                  ...form,
                  photoCompression: {
                    ...form.photoCompression,
                    quality: Number(e.target.value),
                  },
                })
              }
              className="w-full"
            />
          </div>
        </div>
      </section>

      {/* 7. Smart Import / Export Excel & CSV dengan Deteksi Duplikat */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-[#10B981]" />
          Smart Import / Export Excel &amp; CSV (Deteksi Duplikat)
        </h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              exportRowsToSpreadsheet(
                data.freezer_units.map((u) => ({
                  kodeUnit: u.kodeUnit,
                  namaUnit: u.namaUnit,
                  jenisUnit: u.jenisUnit,
                  merek: u.merek,
                  model: u.model,
                  kapasitasLiter: u.kapasitasLiter,
                  owner: u.owner,
                  hargaPembelian: u.hargaPembelian,
                  statusUnit: u.statusUnit,
                  lokasiUnit: u.lokasiUnit,
                })),
                'Inventaris_Unit_SEWAin',
                'xlsx'
              )
            }
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold hover:bg-slate-50"
          >
            Export Unit (XLSX)
          </button>
          <button
            type="button"
            onClick={() =>
              exportRowsToSpreadsheet(
                data.customers.map((c) => ({
                  kodePelanggan: c.kodePelanggan,
                  nik: c.nik,
                  nama: c.nama,
                  noHp: c.noHp,
                  noWa: c.noWa,
                  alamatKtp: c.alamatKtp,
                  lokasiPenggunaanDefault: c.lokasiPenggunaanDefault,
                })),
                'Pelanggan_SEWAin',
                'xlsx'
              )
            }
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold hover:bg-slate-50"
          >
            Export Pelanggan (XLSX)
          </button>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
          <select
            value={importTarget}
            onChange={(e) => {
              setImportTarget(e.target.value as 'units' | 'customers');
              setImportPreview(null);
            }}
            className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs bg-white"
          >
            <option value="units">Import Data Unit (Cek duplikat Kode Unit)</option>
            <option value="customers">Import Pelanggan (Cek duplikat NIK)</option>
          </select>
          <label className="min-h-[42px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#0369A1]">
            <Upload className="w-4 h-4" />
            Pilih File XLSX / CSV
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => handleSmartImportFile(e.target.files?.[0])}
            />
          </label>
        </div>

        {importPreview && (
          <div className="rounded-xl bg-sky-50 border border-sky-200 p-3.5 text-xs space-y-2.5">
            <p className="font-bold text-[#0A2540]">
              Hasil Deteksi: {importPreview.newCount} data baru · {importPreview.dupCount} duplikat ditemukan
            </p>
            {importPreview.dupCount > 0 && (
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={updateDuplicates}
                  onChange={(e) => setUpdateDuplicates(e.target.checked)}
                />
                Timpa / perbarui data duplikat (jika tidak dicentang, duplikat dilewati)
              </label>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleConfirmImport}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#0284C7] text-white font-semibold"
              >
                Jalankan Import
              </button>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white"
              >
                Batal
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 8. Backup & Restore JSON/ZIP + SHA-256 + Audit Log */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-[#172B4D] flex items-center gap-2">
          <DatabaseBackup className="w-4 h-4 text-[#0284C7]" />
          Backup &amp; Restore JSON/ZIP (Checksum SHA-256)
        </h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleCreateBackup('json')}
            className="min-h-[42px] px-4 rounded-xl bg-[#0A2540] text-white text-xs font-semibold hover:bg-[#0284C7]"
          >
            Unduh Backup JSON
          </button>
          <button
            type="button"
            onClick={() => handleCreateBackup('zip')}
            className="min-h-[42px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold hover:bg-[#0369A1]"
          >
            Unduh Backup ZIP + SHA-256
          </button>
          <label className="min-h-[42px] px-4 rounded-xl border border-slate-300 text-[#172B4D] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50">
            <Upload className="w-4 h-4" />
            Restore JSON / ZIP
            <input
              type="file"
              accept=".json,.zip"
              className="hidden"
              onChange={(e) => handleRestoreFile(e.target.files?.[0])}
            />
          </label>
        </div>

        {data.backup_audit_logs.length > 0 && (
          <div className="space-y-1.5 pt-2">
            <p className="text-xs font-semibold text-slate-600">Audit Log Backup &amp; Restore</p>
            <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
              {data.backup_audit_logs
                .slice()
                .sort((a, b) => (b.clientCreatedAt || '').localeCompare(a.clientCreatedAt || ''))
                .slice(0, 15)
                .map((log) => (
                  <div key={log.id} className="p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#172B4D]">
                        {log.action} · <span className="text-slate-500 font-normal">{log.detail}</span>
                      </p>
                      {log.checksum && (
                        <p className="font-mono text-[10px] text-slate-400 truncate">
                          SHA-256: {log.checksum}
                        </p>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {formatDateId(log.clientCreatedAt)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </section>

      {/* 9. Factory Reset Berkonfirmasi */}
      <section className="rounded-2xl bg-white border border-red-200 p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#EF4444] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4" />
          Factory Reset Berkonfirmasi
        </h3>
        <p className="text-xs text-slate-600">
          Tindakan ini menghapus data lokal IndexedDB dan Firestore sesuai ruang lingkup yang dipilih. Lakukan backup terlebih dahulu.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { id: 'settings', label: 'Reset Pengaturan Saja' },
            { id: 'transactions', label: 'Reset Transaksi & Pengembalian' },
            { id: 'all', label: 'Hapus Semua Data' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setResetScope(opt.id as 'settings' | 'transactions' | 'all')}
              className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold ${
                resetScope === opt.id
                  ? 'border-[#EF4444] bg-red-50 text-[#EF4444]'
                  : 'border-slate-200 text-slate-600'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder='Ketik "KONFIRMASI RESET"'
            className="flex-1 min-h-[44px] px-3 rounded-xl border border-red-300 text-xs font-mono"
          />
          <button
            type="button"
            onClick={handleFactoryReset}
            className="min-h-[44px] px-4 rounded-xl bg-[#EF4444] text-white text-xs font-semibold hover:bg-red-600 whitespace-nowrap"
          >
            Eksekusi Reset
          </button>
        </div>
      </section>

      <PdfPreviewModal doc={pdfPreviewDoc} onClose={() => setPdfPreviewDoc(null)} />
    </div>
  );
};
