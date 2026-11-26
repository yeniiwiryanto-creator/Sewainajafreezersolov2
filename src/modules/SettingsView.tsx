import React, { useState } from 'react';
import {
  Bell,
  Building2,
  Cloud,
  CreditCard,
  DatabaseBackup,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  LogOut,
  Palette,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
  Plus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { BankAccountInfo, CompanySettings } from '../types';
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
  const [newClause, setNewClause] = useState('');
  const [newBank, setNewBank] = useState<BankAccountInfo>({
    bankName: '',
    accountNumber: '',
    accountHolder: '',
  });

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

        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Judul Header PDF</label>
            <input
              value={form.pdfTemplate.headerTitle}
              onChange={(e) =>
                setForm({ ...form, pdfTemplate: { ...form.pdfTemplate, headerTitle: e.target.value } })
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Margin A4 (mm) &amp; Font (pt)</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={8}
                max={25}
                value={form.pdfTemplate.marginMm}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pdfTemplate: { ...form.pdfTemplate, marginMm: Number(e.target.value) || 14 },
                  })
                }
                className="w-1/2 min-h-[42px] px-2.5 rounded-xl border border-slate-300 text-xs font-mono"
              />
              <input
                type="number"
                min={8}
                max={13}
                value={form.pdfTemplate.fontSizePt}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pdfTemplate: { ...form.pdfTemplate, fontSizePt: Number(e.target.value) || 10 },
                  })
                }
                className="w-1/2 min-h-[42px] px-2.5 rounded-xl border border-slate-300 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        {/* Live Mini A4 Preview */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-semibold text-slate-500 mb-2">Live Preview Header Dokumen PDF (A4)</p>
          <div
            className="bg-white border border-slate-300 rounded-lg shadow-xs overflow-hidden"
            style={{ padding: `${Math.max(8, form.pdfTemplate.marginMm)}px` }}
          >
            <div className="bg-[#0A2540] text-white p-3 rounded flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {form.pdfTemplate.showLogo && form.companyLogo && (
                  <img src={form.companyLogo} alt="Logo" className="w-9 h-9 rounded object-cover bg-white" />
                )}
                <div className="min-w-0">
                  <p className="font-bold truncate" style={{ fontSize: `${form.pdfTemplate.fontSizePt + 2}px` }}>
                    {form.pdfTemplate.headerTitle || form.companyName}
                  </p>
                  <p className="text-[10px] text-sky-200 truncate">{form.companyAddress}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs font-bold">INVOICE SEWA</p>
                <p className="text-[10px] font-mono">INV/SAF/2026/0001</p>
              </div>
            </div>
            <p className="mt-2 text-[10px] text-slate-500 text-center">{form.pdfTemplate.footerNote}</p>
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
    </div>
  );
};
