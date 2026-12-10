import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  CheckCircle2,
  ChevronRight,
  Cloud,
  CreditCard,
  DatabaseBackup,
  Download,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  LayoutTemplate,
  Loader2,
  LogOut,
  Maximize2,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  ShieldAlert,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { BankAccountInfo, CompanySettings, FactoryResetScope } from '../types';
import { createDefaultSettings } from '../services/syncEngine';
import {
  generateSamplePdf,
  generateSamplePdfPreview,
  type SamplePaymentStatus,
} from '../utils/pdfGenerator';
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
  toUpperText,
} from '../utils/format';
import { SignaturePad } from '../components/SignaturePad';
import { PhotoUploader } from '../components/PhotoUploader';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { PdfPreviewModal, type PdfPreviewDoc } from '../components/PdfPreviewModal';
import { usePdfAutoOpenPreference } from '../utils/pdfAutoOpen';
import { prepareTransparentPdfSignatures } from '../utils/signatureBgRemove';
import { shouldSyncSettingsSnapshot } from '../utils/manualInputGuard';
import {
  compressPdfAssetDataUrl,
  readFileAsDataUrl,
  removeImageBackgroundFromDataUrl,
  type BgRemoveMode,
} from '../utils/imageBgRemove';
import { NominalInput } from '../components/NumericInput';

const CHECKERBOARD_BG_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
  backgroundSize: '14px 14px',
  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
  backgroundColor: '#ffffff',
};

export const FACTORY_RESET_CONFIRM_CODE = '12345';

export const isResetConfirmationValid = (value: string): boolean =>
  value.trim() === FACTORY_RESET_CONFIRM_CODE;

type SettingsMenuId =
  | 'profile'
  | 'theme'
  | 'contract'
  | 'pdf'
  | 'payment'
  | 'notifications'
  | 'image_quality'
  | 'import_export'
  | 'backup'
  | 'reset';

interface SettingsMenuItem {
  id: SettingsMenuId;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  icon3d: string;
  isConfig: boolean;
  isDanger?: boolean;
}

const SETTINGS_MENU_ITEMS: SettingsMenuItem[] = [
  {
    id: 'profile',
    title: 'Profile Perusahaan',
    subtitle: 'Profil perusahaan & tanda tangan permanen owner & petugas',
    icon: Building2,
    icon3d: '/assets/settings-icons/profile.png',
    isConfig: true,
  },
  {
    id: 'theme',
    title: 'Tema Aplikasi',
    subtitle: 'Pengaturan tampilan & tema',
    icon: Palette,
    icon3d: '/assets/settings-icons/theme.png',
    isConfig: true,
  },
  {
    id: 'contract',
    title: 'Perjanjian Sewa',
    subtitle: 'Poin Surat Perjanjian',
    icon: ScrollText,
    icon3d: '/assets/settings-icons/contract.png',
    isConfig: true,
  },
  {
    id: 'pdf',
    title: 'Custom Template PDF',
    subtitle: 'Kustomisasi template PDF A4',
    icon: LayoutTemplate,
    icon3d: '/assets/settings-icons/pdf.png',
    isConfig: true,
  },
  {
    id: 'payment',
    title: 'Metode Pembayaran',
    subtitle: 'Metode Pembayaran (Bank, QRIS & Tunai)',
    icon: CreditCard,
    icon3d: '/assets/settings-icons/payment.png',
    isConfig: true,
  },
  {
    id: 'notifications',
    title: 'Notifikasi',
    subtitle: 'Notifikasi pintar',
    icon: Bell,
    icon3d: '/assets/settings-icons/notifications.png',
    isConfig: true,
  },
  {
    id: 'image_quality',
    title: 'Image Quality',
    subtitle: 'Kualitas & kompresi foto',
    icon: ImageIcon,
    icon3d: '/assets/settings-icons/image_quality.png',
    isConfig: true,
  },
  {
    id: 'import_export',
    title: 'Import Export Data',
    subtitle: 'Smart import/export data Excel & CSV',
    icon: FileSpreadsheet,
    icon3d: '/assets/settings-icons/import_export.png',
    isConfig: false,
  },
  {
    id: 'backup',
    title: 'Backup Data',
    subtitle: 'Backup & Restore JSON',
    icon: DatabaseBackup,
    icon3d: '/assets/settings-icons/backup.png',
    isConfig: false,
  },
  {
    id: 'reset',
    title: 'Reset',
    subtitle: 'Factory reset berkonfirmasi',
    icon: ShieldAlert,
    icon3d: '/assets/settings-icons/reset.png',
    isConfig: false,
    isDanger: true,
  },
];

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
  const [activeMenu, setActiveMenu] = useState<SettingsMenuId>('profile');
  const [profileSubTab, setProfileSubTab] = useState<'company' | 'signatures'>('company');
  const [pdfSubTab, setPdfSubTab] = useState<'header' | 'typography' | 'background' | 'preview'>('header');
  const [paymentSubTab, setPaymentSubTab] = useState<'bank' | 'qris_cash'>('bank');
  const [importExportSubTab, setImportExportSubTab] = useState<'export' | 'import'>('export');
  const [backupSubTab, setBackupSubTab] = useState<'archive' | 'audit'>('archive');
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [previewDocType, setPreviewDocType] = useState<'invoice' | 'contract'>('invoice');
  const [previewPayStatus, setPreviewPayStatus] = useState<SamplePaymentStatus>('Lunas');
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<PdfPreviewDoc | null>(null);
  const [downloadingSample, setDownloadingSample] = useState<'invoice' | 'contract' | null>(null);
  const [autoOpenPdf, setAutoOpenPdf] = usePdfAutoOpenPreference();

  // PDF Page Background Upload + Auto Remove Background state
  const [pageBgAutoRemove, setPageBgAutoRemove] = useState(true);
  const [pageBgRemoveMode, setPageBgRemoveMode] = useState<BgRemoveMode>('smart-edge');
  const [pageBgTolerance, setPageBgTolerance] = useState(38);
  const [processingPageBg, setProcessingPageBg] = useState(false);
  const [pageBgRawSource, setPageBgRawSource] = useState('');

  // PDF Header Background Upload (Galeri) + Optional Remove Background state
  const [headerBgAutoRemove, setHeaderBgAutoRemove] = useState(false);
  const [headerBgRemoveMode, setHeaderBgRemoveMode] = useState<BgRemoveMode>('smart-edge');
  const [headerBgTolerance, setHeaderBgTolerance] = useState(38);
  const [processingHeaderBg, setProcessingHeaderBg] = useState(false);
  const [headerBgRawSource, setHeaderBgRawSource] = useState('');

  const [newClause, setNewClause] = useState('');
  const [newBank, setNewBank] = useState<BankAccountInfo>({
    bankName: '',
    accountNumber: '',
    accountHolder: '',
  });

  const lastSyncedSettingsJsonRef = useRef<string>(JSON.stringify(settings));
  const formJsonRef = useRef<string>(JSON.stringify(form));
  formJsonRef.current = JSON.stringify(form);

  useEffect(() => {
    const incomingJson = JSON.stringify(settings);
    if (shouldSyncSettingsSnapshot(formJsonRef.current, incomingJson, lastSyncedSettingsJsonRef.current)) {
      lastSyncedSettingsJsonRef.current = incomingJson;
      setForm(settings);
    } else if (formJsonRef.current === lastSyncedSettingsJsonRef.current) {
      lastSyncedSettingsJsonRef.current = incomingJson;
    }
  }, [settings]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(settings),
    [form, settings]
  );

  const currentMenuMeta = useMemo(
    () => SETTINGS_MENU_ITEMS.find((item) => item.id === activeMenu) || SETTINGS_MENU_ITEMS[0],
    [activeMenu]
  );

  const handleSelectMenu = (id: SettingsMenuId) => {
    setActiveMenu(id);
    if (typeof window !== 'undefined' && window.innerWidth < 1024 && panelRef.current) {
      panelRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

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
    setPageBgRawSource('');
    setHeaderBgRawSource('');
    notify('Template PDF dikembalikan ke pengaturan default. Klik "Simpan Pengaturan" untuk menerapkan.', 'info');
  };

  const handleUploadPageBg = async (file?: File) => {
    if (!file) return;
    setProcessingPageBg(true);
    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      setPageBgRawSource(rawDataUrl);
      const processed = pageBgAutoRemove
        ? await removeImageBackgroundFromDataUrl(rawDataUrl, {
            mode: pageBgRemoveMode,
            tolerance: pageBgTolerance,
            maxWidth: 760,
            maxHeight: 760,
            maxChars: 140000,
          })
        : await compressPdfAssetDataUrl(rawDataUrl, {
            maxWidth: 900,
            maxHeight: 900,
            maxChars: 140000,
          });
      updatePdfTemplate({ backgroundImage: processed });
      notify(
        pageBgAutoRemove
          ? 'Background PDF diunggah & latar belakang otomatis dihapus (PNG transparan).'
          : 'Background PDF berhasil diunggah dari galeri.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses gambar background PDF.', 'error');
    } finally {
      setProcessingPageBg(false);
    }
  };

  const handleRemovePageBgNow = async (
    nextMode: BgRemoveMode = pageBgRemoveMode,
    nextTolerance: number = pageBgTolerance
  ) => {
    const source = pageBgRawSource || form.pdfTemplate.backgroundImage;
    if (!source) return;
    setProcessingPageBg(true);
    try {
      const cleaned = await removeImageBackgroundFromDataUrl(source, {
        mode: nextMode,
        tolerance: nextTolerance,
        maxWidth: 760,
        maxHeight: 760,
        maxChars: 140000,
      });
      updatePdfTemplate({ backgroundImage: cleaned });
      notify('Background gambar PDF berhasil dihapus menjadi PNG transparan.', 'success');
    } catch {
      notify('Gagal menghapus background gambar PDF.', 'error');
    } finally {
      setProcessingPageBg(false);
    }
  };

  const handleRestorePageBgRaw = async () => {
    if (!pageBgRawSource) return;
    setProcessingPageBg(true);
    try {
      const restored = await compressPdfAssetDataUrl(pageBgRawSource, {
        maxWidth: 900,
        maxHeight: 900,
        maxChars: 140000,
      });
      updatePdfTemplate({ backgroundImage: restored });
      notify('Gambar background PDF dikembalikan ke gambar asli.', 'info');
    } finally {
      setProcessingPageBg(false);
    }
  };

  const handleUploadHeaderBg = async (file?: File) => {
    if (!file) return;
    setProcessingHeaderBg(true);
    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      setHeaderBgRawSource(rawDataUrl);
      const processed = headerBgAutoRemove
        ? await removeImageBackgroundFromDataUrl(rawDataUrl, {
            mode: headerBgRemoveMode,
            tolerance: headerBgTolerance,
            maxWidth: 820,
            maxHeight: 360,
            maxChars: 110000,
          })
        : await compressPdfAssetDataUrl(rawDataUrl, {
            maxWidth: 920,
            maxHeight: 380,
            maxChars: 110000,
          });
      updatePdfTemplate({ headerBackgroundImage: processed });
      notify(
        headerBgAutoRemove
          ? 'Background header PDF diunggah & latar belakang otomatis dihapus.'
          : 'Background header PDF berhasil diunggah dari galeri.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses gambar background header PDF.', 'error');
    } finally {
      setProcessingHeaderBg(false);
    }
  };

  const handleRemoveHeaderBgNow = async (
    nextMode: BgRemoveMode = headerBgRemoveMode,
    nextTolerance: number = headerBgTolerance
  ) => {
    const source = headerBgRawSource || form.pdfTemplate.headerBackgroundImage;
    if (!source) return;
    setProcessingHeaderBg(true);
    try {
      const cleaned = await removeImageBackgroundFromDataUrl(source, {
        mode: nextMode,
        tolerance: nextTolerance,
        maxWidth: 820,
        maxHeight: 360,
        maxChars: 110000,
      });
      updatePdfTemplate({ headerBackgroundImage: cleaned });
      notify('Background gambar header PDF berhasil dihapus menjadi transparan.', 'success');
    } catch {
      notify('Gagal menghapus background gambar header PDF.', 'error');
    } finally {
      setProcessingHeaderBg(false);
    }
  };

  const handleRestoreHeaderBgRaw = async () => {
    if (!headerBgRawSource) return;
    setProcessingHeaderBg(true);
    try {
      const restored = await compressPdfAssetDataUrl(headerBgRawSource, {
        maxWidth: 920,
        maxHeight: 380,
        maxChars: 110000,
      });
      updatePdfTemplate({ headerBackgroundImage: restored });
      notify('Gambar background header dikembalikan ke gambar asli.', 'info');
    } finally {
      setProcessingHeaderBg(false);
    }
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
  const [resetScope, setResetScope] = useState<FactoryResetScope>('settings');
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);

  const handleSaveAllSettings = async () => {
    const clampMargin = (val: number | undefined, fallback: number) =>
      val && val > 0 ? Math.min(35, Math.max(8, Math.trunc(val))) : fallback;
    const baseMargin = clampMargin(form.pdfTemplate.marginMm, 14);
    const sanitized: CompanySettings = {
      ...form,
      companyName: toUpperText(form.companyName) || form.companyName,
      companyTagline: toUpperText(form.companyTagline),
      companyAddress: toUpperText(form.companyAddress),
      ownerName: toUpperText(form.ownerName),
      ownerTitle: toUpperText(form.ownerTitle),
      officerName: toUpperText(form.officerName),
      contractClauses: (form.contractClauses || []).map((c) => toUpperText(c)).filter(Boolean),
      paymentMethods: {
        ...form.paymentMethods,
        banks: (form.paymentMethods?.banks || []).map((b) => ({
          ...b,
          bankName: toUpperText(b.bankName),
          accountNumber: toUpperText(b.accountNumber),
          accountHolder: toUpperText(b.accountHolder),
        })),
      },
      pdfTemplate: {
        ...form.pdfTemplate,
        headerTitle: toUpperText(form.pdfTemplate.headerTitle),
        contractTitle: toUpperText(form.pdfTemplate.contractTitle || ''),
        footerNote: toUpperText(form.pdfTemplate.footerNote),
        marginMm: baseMargin,
        marginTopMm: clampMargin(form.pdfTemplate.marginTopMm, baseMargin),
        marginBottomMm: clampMargin(form.pdfTemplate.marginBottomMm, baseMargin),
        marginLeftMm: clampMargin(form.pdfTemplate.marginLeftMm, baseMargin),
        marginRightMm: clampMargin(form.pdfTemplate.marginRightMm, baseMargin),
      },
      notifications: {
        ...form.notifications,
        remindDaysBefore:
          form.notifications.remindDaysBefore > 0
            ? Math.min(14, Math.max(1, Math.trunc(form.notifications.remindDaysBefore)))
            : 3,
      },
    };
    lastSyncedSettingsJsonRef.current = JSON.stringify(sanitized);
    setForm(sanitized);
    await saveSettings(sanitized);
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
    if (resetting) return;
    if (!isResetConfirmationValid(resetConfirmText)) {
      notify(`Ketik angka "${FACTORY_RESET_CONFIRM_CODE}" untuk melanjutkan.`, 'error');
      return;
    }
    setResetting(true);
    try {
      await factoryReset(resetScope);
      setResetConfirmText('');
    } catch {
      // Notification handled in factoryReset
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header + Primary Save Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#F8FAFC] tracking-tight">
            Pengaturan &amp; Sinkronisasi
          </h2>
          <p className="text-xs sm:text-sm text-[#94A3B8] mt-1 leading-relaxed">
            Pilih menu pengaturan di bawah untuk mengelola profil, template PDF A4, metode pembayaran, data, dan sistem.
          </p>
        </div>
        <div className="flex items-center gap-3 self-start sm:self-auto">
          {hasUnsavedChanges && (
            <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">
              Perubahan belum disimpan
            </span>
          )}
          <button
            type="button"
            onClick={handleSaveAllSettings}
            className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/40 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(56,189,248,0.35)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            Simpan Pengaturan
          </button>
        </div>
      </div>

      {/* Sync Profile Card */}
      <section className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-slate-400/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_32px_rgba(0,0,0,0.36)] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 min-w-0">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Akun Google'}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full border-2 border-emerald-400/80 shadow-[0_0_14px_rgba(52,211,153,0.28)] shrink-0 object-cover"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-emerald-500/20 border-2 border-emerald-400 text-emerald-300 text-lg font-extrabold flex items-center justify-center shadow-[0_0_16px_rgba(52,211,153,0.28)] shrink-0">
                {(user?.displayName || user?.email || 'Y')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <p className="text-sm sm:text-base font-bold text-[#F8FAFC] truncate">
                  {user?.displayName || 'Pengguna'}
                </p>
              </div>
              <p className="text-xs text-[#94A3B8] truncate">{user?.email}</p>
              <p className="text-[11px] font-mono tabular-nums text-[#94A3B8] mt-0.5">
                Sync:{' '}
                <span
                  className={
                    syncStatus === 'synced'
                      ? 'text-emerald-400 font-semibold'
                      : syncStatus === 'error'
                        ? 'text-rose-400 font-semibold'
                        : 'text-sky-300 font-semibold'
                  }
                >
                  {syncStatus.toUpperCase()}
                </span>{' '}
                · Antrean Offline: {pendingSyncCount}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={syncNow}
              className="min-h-[42px] px-4 rounded-xl bg-[#16223A] hover:bg-[#1C2B48] border border-slate-400/20 text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-sky-300" />
              Sinkronkan Sekarang
            </button>
            <button
              type="button"
              onClick={logout}
              className="min-h-[42px] px-4 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-xs font-semibold text-rose-400 inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
        <div className="pt-2.5 border-t border-slate-400/10">
          <PWAInstallButton />
        </div>
      </section>

      {/* Main Settings Menu (10 Categories Grid) + Active Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-5 items-start">
        {/* Menu Navigation */}
        <nav
          aria-label="Menu Pengaturan"
          className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-slate-400/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_32px_rgba(0,0,0,0.36)] p-3.5 lg:sticky lg:top-4"
        >
          <div className="px-1 pt-0.5 pb-3 border-b border-slate-400/10 mb-3">
            <p className="text-sm font-bold text-[#F8FAFC]">Menu Pengaturan</p>
            <p className="text-[11px] text-[#94A3B8] mt-0.5">10 kategori pengaturan sistem</p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5">
            {SETTINGS_MENU_ITEMS.map((item) => {
              const isActive = activeMenu === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectMenu(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full min-h-[62px] p-2.5 rounded-xl text-left transition-all flex items-center gap-2.5 border cursor-pointer ${
                    isActive
                      ? item.isDanger
                        ? 'bg-rose-500/15 border-rose-400 text-rose-200 shadow-[0_0_16px_rgba(248,113,113,0.28)]'
                        : 'bg-sky-500/15 border-sky-400 text-[#F8FAFC] shadow-[0_0_16px_rgba(56,189,248,0.28)]'
                      : item.isDanger
                        ? 'bg-[#131F35] border-slate-400/15 text-rose-400 hover:bg-rose-500/10 hover:border-rose-400/35'
                        : 'bg-[#131F35] border-slate-400/15 text-[#F8FAFC] hover:bg-[#182744] hover:border-sky-400/35'
                  }`}
                >
                  <span className="w-10 h-10 rounded-xl bg-[#0D172B]/70 border border-white/[0.06] flex items-center justify-center shrink-0 overflow-hidden p-0.5">
                    <img
                      src={item.icon3d}
                      alt={item.title}
                      className="w-9 h-9 object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-bold leading-tight truncate ${
                        item.isDanger ? 'text-rose-400' : 'text-[#F8FAFC]'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p
                      className={`text-[10px] leading-snug line-clamp-1 mt-0.5 ${
                        isActive
                          ? item.isDanger
                            ? 'text-rose-200/80'
                            : 'text-sky-200/85'
                          : 'text-[#94A3B8]'
                      }`}
                    >
                      {item.subtitle}
                    </p>
                  </div>
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 hidden lg:block ${
                      isActive ? 'text-sky-300' : 'text-slate-500'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </nav>

        {/* Active Settings Content Panel */}
        <div
          ref={panelRef}
          className={`rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border ${
            currentMenuMeta.isDanger ? 'border-rose-400/35' : 'border-slate-400/15'
          } shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_32px_rgba(0,0,0,0.36)] p-4 sm:p-6 space-y-5 min-w-0`}
        >
          {/* Active Panel Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-400/15">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border p-1 ${
                  currentMenuMeta.isDanger
                    ? 'bg-rose-500/10 border-rose-400/30'
                    : 'bg-[#131F35] border-slate-400/20'
                }`}
              >
                <img
                  src={currentMenuMeta.icon3d}
                  alt={currentMenuMeta.title}
                  className="w-10 h-10 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]"
                />
              </div>
              <div className="min-w-0">
                <h3
                  className={`text-base sm:text-lg font-bold ${
                    currentMenuMeta.isDanger ? 'text-rose-400' : 'text-[#F8FAFC]'
                  }`}
                >
                  {currentMenuMeta.title}
                </h3>
                <p className="text-xs text-[#94A3B8] mt-0.5">{currentMenuMeta.subtitle}</p>
              </div>
            </div>
          </div>

          {/* 1. PROFILE PERUSAHAAN */}
          {activeMenu === 'profile' && (
            <div className="space-y-5">
              {/* Submenu Switcher Pill */}
              <div className="flex flex-col sm:inline-flex sm:flex-row gap-1.5 rounded-xl bg-[#0B1220] border border-slate-400/15 p-1.5">
                <button
                  type="button"
                  onClick={() => setProfileSubTab('company')}
                  className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold text-left sm:text-center border transition-all cursor-pointer ${
                    profileSubTab === 'company'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  Identitas Perusahaan &amp; Logo
                </button>
                <button
                  type="button"
                  onClick={() => setProfileSubTab('signatures')}
                  className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold text-left sm:text-center border transition-all cursor-pointer ${
                    profileSubTab === 'signatures'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  Tanda Tangan Permanen Owner &amp; Petugas
                </button>
              </div>

              {profileSubTab === 'company' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#F8FAFC] mb-1.5">Nama Perusahaan</label>
                      <input
                        value={form.companyName}
                        onChange={(e) => setForm((prev) => ({ ...prev, companyName: e.target.value }))}
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0B1220] border border-slate-400/20 text-[#F8FAFC] text-sm focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#F8FAFC] mb-1.5">Tagline</label>
                      <input
                        value={form.companyTagline}
                        onChange={(e) => setForm((prev) => ({ ...prev, companyTagline: e.target.value }))}
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0B1220] border border-slate-400/20 text-[#F8FAFC] text-sm focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#F8FAFC] mb-1.5">Telepon / WhatsApp Kantor</label>
                      <input
                        value={form.companyPhone}
                        onChange={(e) => setForm((prev) => ({ ...prev, companyPhone: e.target.value }))}
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0B1220] border border-slate-400/20 text-[#F8FAFC] text-sm font-mono tabular-nums focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#F8FAFC] mb-1.5">Email Kantor</label>
                      <input
                        type="email"
                        value={form.companyEmail}
                        onChange={(e) => setForm((prev) => ({ ...prev, companyEmail: e.target.value }))}
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0B1220] border border-slate-400/20 text-[#F8FAFC] text-sm focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 transition-all"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#F8FAFC] mb-1.5">Alamat Kantor / Gudang</label>
                      <input
                        value={form.companyAddress}
                        onChange={(e) => setForm((prev) => ({ ...prev, companyAddress: e.target.value }))}
                        className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#0B1220] border border-slate-400/20 text-[#F8FAFC] text-sm focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 transition-all"
                      />
                    </div>
                  </div>

                  <PhotoUploader
                    labels={['Logo Perusahaan (Untuk Header & PDF)']}
                    values={[form.companyLogo]}
                    onChange={([logo]) => setForm((prev) => ({ ...prev, companyLogo: logo || '' }))}
                    entityType="company_settings"
                    entityId="logo"
                  />
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Data Nama Owner & Petugas */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Nama Owner</label>
                      <input
                        value={form.ownerName}
                        onChange={(e) => setForm((prev) => ({ ...prev, ownerName: e.target.value }))}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Jabatan Owner</label>
                      <input
                        value={form.ownerTitle}
                        onChange={(e) => setForm((prev) => ({ ...prev, ownerTitle: e.target.value }))}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold mb-1">
                        Nama Petugas Lapangan Tetap (Otomatis untuk Transaksi &amp; PDF)
                      </label>
                      <input
                        value={form.officerName || ''}
                        onChange={(e) => setForm((prev) => ({ ...prev, officerName: e.target.value }))}
                        placeholder="Contoh: Andi Pratama (jika kosong menggunakan nama akun Google)"
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-sm"
                      />
                    </div>
                  </div>

                  {/* Tanda Tangan Permanen Owner */}
                  <div className="pt-3 border-t border-white/10 space-y-4">
                    <SignaturePad
                      label="Tanda Tangan Permanen Owner (Otomatis Disematkan ke Invoice & Perjanjian PDF)"
                      value={form.ownerSignature}
                      onChange={(sig) => setForm((prev) => ({ ...prev, ownerSignature: sig }))}
                      height={130}
                    />

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                      <div>
                        <label className="block font-semibold mb-1">Lebar TTD ({form.ownerSigWidth}mm)</label>
                        <input
                          type="range"
                          min={20}
                          max={65}
                          value={form.ownerSigWidth}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, ownerSigWidth: Number(e.target.value) }))
                          }
                          className="w-full accent-[#0284C7]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Tinggi TTD ({form.ownerSigHeight}mm)</label>
                        <input
                          type="range"
                          min={10}
                          max={35}
                          value={form.ownerSigHeight}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, ownerSigHeight: Number(e.target.value) }))
                          }
                          className="w-full accent-[#0284C7]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Offset X ({form.ownerSigOffsetX}mm)</label>
                        <input
                          type="range"
                          min={-15}
                          max={15}
                          value={form.ownerSigOffsetX}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, ownerSigOffsetX: Number(e.target.value) }))
                          }
                          className="w-full accent-[#0284C7]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Offset Y ({form.ownerSigOffsetY}mm)</label>
                        <input
                          type="range"
                          min={-10}
                          max={10}
                          value={form.ownerSigOffsetY}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, ownerSigOffsetY: Number(e.target.value) }))
                          }
                          className="w-full accent-[#0284C7]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Tanda Tangan Permanen Petugas */}
                  <div className="pt-3 border-t border-white/10">
                    <SignaturePad
                      label="Tanda Tangan Permanen Petugas (Otomatis Disematkan ke Transaksi, Invoice & Perjanjian PDF)"
                      value={form.officerSignature || ''}
                      onChange={(sig) => setForm((prev) => ({ ...prev, officerSignature: sig }))}
                      height={130}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. TEMA APLIKASI */}
          {activeMenu === 'theme' && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-semibold text-white mb-2">
                  Preset Palet Warna Aplikasi
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { id: 'blue-ocean', label: 'Blue Ocean Navy', swatch: '#0284C7' },
                    { id: 'emerald-mint', label: 'Emerald Cold', swatch: '#059669' },
                    { id: 'slate-graphite', label: 'Slate Graphite', swatch: '#334155' },
                    { id: 'royal-indigo', label: 'Royal Indigo', swatch: '#4F46E5' },
                  ].map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          themePreset: preset.id as CompanySettings['themePreset'],
                        }))
                      }
                      className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                        form.themePreset === preset.id
                          ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                          : 'border-slate-400/16 text-slate-300 hover:bg-[#0B1220]'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: preset.swatch }}
                      />
                      <span className="truncate">{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Tipografi Utama</label>
                  <select
                    value={form.fontFamily}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        fontFamily: e.target.value as CompanySettings['fontFamily'],
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-sm bg-[#0B1730]"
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
                      value={form.customBgColor || '#060B18'}
                      onChange={(e) => setForm((prev) => ({ ...prev, customBgColor: e.target.value }))}
                      className="h-11 w-14 rounded-lg border border-slate-400/20 p-1 bg-[#0B1730] cursor-pointer"
                    />
                    <input
                      value={form.customBgColor}
                      onChange={(e) => setForm((prev) => ({ ...prev, customBgColor: e.target.value }))}
                      className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3. PERJANJIAN SEWA */}
          {activeMenu === 'contract' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-white">
                  Daftar Pasal / Poin Surat Perjanjian Sewa Freezer
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {(form.contractClauses || []).length} pasal aktif
                </span>
              </div>

              <div className="space-y-2.5">
                {(form.contractClauses || []).map((clause, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="text-xs font-mono tabular-nums font-bold text-slate-400 pt-2.5 w-6">
                      {idx + 1}.
                    </span>
                    <textarea
                      rows={2}
                      value={clause}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setForm((prev) => ({
                          ...prev,
                          contractClauses: (prev.contractClauses || []).map((c, i) =>
                            i === idx ? nextVal : c
                          ),
                        }));
                      }}
                      className="flex-1 p-2.5 rounded-xl border border-slate-400/20 text-xs leading-relaxed"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          contractClauses: (prev.contractClauses || []).filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label={`Hapus pasal ${idx + 1}`}
                      className="min-h-[42px] min-w-[42px] rounded-xl border border-slate-400/16 text-rose-300 flex items-center justify-center hover:bg-rose-500/20"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-white/10 flex flex-col sm:flex-row gap-2">
                <input
                  value={newClause}
                  onChange={(e) => setNewClause(e.target.value)}
                  placeholder="Tambah poin perjanjian baru..."
                  className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newClause.trim()) return;
                    const trimmedClause = toUpperText(newClause);
                    setForm((prev) => ({
                      ...prev,
                      contractClauses: [...(prev.contractClauses || []), trimmedClause],
                    }));
                    setNewClause('');
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0284C7] whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" /> Tambah Pasal
                </button>
              </div>
            </div>
          )}

          {/* 4. CUSTOM TEMPLATE PDF A4 */}
          {activeMenu === 'pdf' && (
            <div className="space-y-5">
              {/* Submenu Tabs inside Custom Template PDF */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap gap-1.5 rounded-xl bg-[#0B1220] border border-slate-400/15 p-1.5">
                  {[
                    { id: 'header' as const, label: 'Header & Footer' },
                    { id: 'typography' as const, label: 'Font & Warna' },
                    { id: 'background' as const, label: 'Margin & Background' },
                    { id: 'preview' as const, label: 'Live Preview & Unduh' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setPdfSubTab(tab.id)}
                      className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        pdfSubTab === tab.id
                          ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                          : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleResetPdfTemplate}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-400/20 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 hover:bg-[#0B1220]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Default
                </button>
              </div>

              {/* Submenu A: Header, Footer & Elemen */}
              {pdfSubTab === 'header' && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Identitas Header, Footer &amp; Opsi Elemen PDF
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Berlaku untuk dokumen Invoice Sewa dan Surat Perjanjian Sewa Freezer (A4).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Judul Kop / Header Invoice</label>
                      <input
                        value={form.pdfTemplate.headerTitle}
                        onChange={(e) => updatePdfTemplate({ headerTitle: e.target.value })}
                        placeholder="SEWAin Aja Freezer SOC"
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Judul Surat Perjanjian Sewa</label>
                      <input
                        value={form.pdfTemplate.contractTitle || 'SURAT PERJANJIAN SEWA FREEZER'}
                        onChange={(e) => updatePdfTemplate({ contractTitle: e.target.value })}
                        placeholder="SURAT PERJANJIAN SEWA FREEZER"
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold mb-1">
                        Catatan Kaki (Footer Semua Halaman PDF)
                      </label>
                      <input
                        value={form.pdfTemplate.footerNote}
                        onChange={(e) => updatePdfTemplate({ footerNote: e.target.value })}
                        placeholder="Terima kasih telah mempercayakan kebutuhan freezer Anda..."
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs"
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

                  <div className="pt-2 border-t border-white/10">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-100 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoOpenPdf}
                        onChange={(e) => setAutoOpenPdf(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#0284C7]"
                      />
                      Auto-Buka PDF otomatis saat membuat Invoice / Surat Perjanjian (Blob Preview)
                    </label>
                  </div>
                </div>
              )}

              {/* Submenu B: Font & Warna */}
              {pdfSubTab === 'typography' && (
                <div className="space-y-5">
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Type className="w-3.5 h-3.5 text-cyan-300" />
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
                                ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                                : 'border-slate-400/20 bg-[#0B1220] text-slate-200 text-slate-300 hover:bg-[#0B1220]'
                            }`}
                          >
                            <p className={`text-sm font-bold ${f.sampleClass}`}>{f.name}</p>
                            <p className="text-[11px] text-slate-400">{f.desc}</p>
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-xl bg-[#0B1220] border border-slate-400/16 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex-1">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-100">Ukuran Font Dasar Dokumen</span>
                          <span className="font-mono tabular-nums font-bold text-cyan-300">
                            {form.pdfTemplate.fontSizePt} pt
                          </span>
                        </div>
                        <input
                          type="range"
                          min={8}
                          max={13}
                          step={0.5}
                          value={form.pdfTemplate.fontSizePt}
                          onChange={(e) =>
                            updatePdfTemplate({ fontSizePt: Number(e.target.value) || 10 })
                          }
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

                  <div className="pt-4 border-t border-white/10 space-y-3">
                    <div>
                      <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Palette className="w-3.5 h-3.5 text-cyan-300" />
                        Warna Teks, Header &amp; Aksen Dokumen
                      </h4>
                      <p className="text-[11px] text-slate-400">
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
                                ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                                : 'border-slate-400/20 bg-[#0B1220] text-slate-200 text-slate-300 hover:bg-[#0B1220]'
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
                            <label className="block text-[11px] font-semibold mb-1 text-slate-200">
                              {item.label}
                            </label>
                            <div className="flex items-center gap-2">
                              <input
                                type="color"
                                value={currentVal}
                                onChange={(e) => updatePdfTemplate({ [item.key]: e.target.value })}
                                className="h-11 w-12 rounded-lg border border-slate-400/20 p-1 bg-[#0B1730] cursor-pointer shrink-0"
                              />
                              <input
                                value={currentVal}
                                onChange={(e) => updatePdfTemplate({ [item.key]: e.target.value })}
                                className="flex-1 min-w-0 min-h-[44px] px-2.5 rounded-xl border border-slate-400/20 text-xs font-mono uppercase"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Submenu C: Margin & Background */}
              {pdfSubTab === 'background' && (
                <div className="space-y-5">
                  {/* Margin A4 */}
                  <div className="space-y-3">
                    <div>
                      <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Maximize2 className="w-3.5 h-3.5 text-cyan-300" />
                        Opsi Margin Halaman A4 (milimeter)
                      </h4>
                      <p className="text-[11px] text-slate-400">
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
                                ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                                : 'border-slate-400/20 bg-[#0B1220] text-slate-200 text-slate-300 hover:bg-[#0B1220]'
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
                            <label className="block text-[11px] font-semibold mb-1 text-slate-200">
                              {m.label}
                            </label>
                            <NominalInput
                              min={8}
                              max={35}
                              value={val}
                              onChange={(num) => {
                                updatePdfTemplate({
                                  [m.key]: num,
                                  marginPreset: 'custom',
                                  marginMm:
                                    m.key === 'marginLeftMm' && num > 0
                                      ? num
                                      : form.pdfTemplate.marginMm,
                                });
                              }}
                              placeholder="14"
                              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs font-mono tabular-nums"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Background Header PDF */}
                  <div className="pt-4 border-t border-white/10 space-y-4">
                    <div>
                      <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-cyan-300" />
                        Kustomisasi Background Header &amp; Halaman PDF (Upload Galeri + Remove Background)
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Unggah background khusus untuk Header PDF maupun Background/Watermark halaman A4 dari galeri dengan fitur hapus background otomatis.
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-400/16 bg-[#0B1220]/80 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-white">
                            Background Header PDF (Upload Galeri)
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Tampil di belakang kop/banner Header Invoice, Surat Perjanjian, Bukti Pengembalian &amp; Lampiran Foto.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="min-h-[38px] px-3 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#0369A1]">
                            {processingHeaderBg ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>{processingHeaderBg ? 'Memproses...' : 'Pilih dari Galeri'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={processingHeaderBg}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                void handleUploadHeaderBg(f);
                              }}
                              className="hidden"
                            />
                          </label>
                          {form.pdfTemplate.headerBackgroundImage && (
                            <button
                              type="button"
                              onClick={() => {
                                updatePdfTemplate({ headerBackgroundImage: '' });
                                setHeaderBgRawSource('');
                              }}
                              className="min-h-[38px] px-2.5 rounded-xl border border-rose-400/35 bg-[#0B1730] text-rose-300 text-xs font-semibold inline-flex items-center gap-1 hover:bg-rose-500/20"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px]">
                        <label className="inline-flex items-center gap-2 font-semibold text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={headerBgAutoRemove}
                            onChange={(e) => setHeaderBgAutoRemove(e.target.checked)}
                            className="w-4 h-4 accent-[#0284C7]"
                          />
                          Auto Remove Background saat Upload
                        </label>
                        {form.pdfTemplate.headerBackgroundImage && (
                          <>
                            <button
                              type="button"
                              disabled={processingHeaderBg}
                              onClick={() => void handleRemoveHeaderBgNow()}
                              className="min-h-[34px] px-2.5 rounded-lg border border-sky-400/35 bg-sky-500/15 text-cyan-200 font-semibold inline-flex items-center gap-1 hover:bg-sky-500/25 disabled:opacity-50"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              Hapus BG Sekarang
                            </button>
                            {headerBgRawSource && (
                              <button
                                type="button"
                                disabled={processingHeaderBg}
                                onClick={() => void handleRestoreHeaderBgRaw()}
                                className="min-h-[34px] px-2.5 rounded-lg border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-400 text-slate-200 font-semibold inline-flex items-center gap-1 hover:bg-white/10 disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Gambar Asli
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      {form.pdfTemplate.headerBackgroundImage && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div
                            className="h-24 rounded-xl border border-slate-400/20 overflow-hidden flex items-center justify-center relative"
                            style={CHECKERBOARD_BG_STYLE}
                          >
                            <img
                              src={form.pdfTemplate.headerBackgroundImage}
                              alt="Preview Background Header PDF"
                              className="w-full h-full object-cover"
                              style={{ opacity: form.pdfTemplate.headerBackgroundOpacity ?? 0.4 }}
                            />
                            <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-semibold tabular-nums">
                              Header BG ({Math.round((form.pdfTemplate.headerBackgroundOpacity ?? 0.4) * 100)}%)
                            </span>
                          </div>
                          <div className="space-y-2">
                            <div>
                              <label className="block text-[11px] font-semibold mb-1 text-slate-200">
                                Opasitas Background Header ({Math.round((form.pdfTemplate.headerBackgroundOpacity ?? 0.4) * 100)}%)
                              </label>
                              <input
                                type="range"
                                min={0.1}
                                max={1}
                                step={0.05}
                                value={form.pdfTemplate.headerBackgroundOpacity ?? 0.4}
                                onChange={(e) =>
                                  updatePdfTemplate({ headerBackgroundOpacity: Number(e.target.value) })
                                }
                                className="w-full accent-[#0284C7]"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              {[
                                { id: 'smart-edge' as const, label: 'BG: Tepi Cerdas' },
                                { id: 'white-all' as const, label: 'BG: Hapus Putih' },
                              ].map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    setHeaderBgRemoveMode(m.id);
                                    void handleRemoveHeaderBgNow(m.id, headerBgTolerance);
                                  }}
                                  className={`min-h-[32px] px-2 rounded-lg border text-[10px] font-semibold ${
                                    headerBgRemoveMode === m.id
                                      ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                                      : 'border-slate-400/20 bg-[#0B1220] text-slate-200 text-slate-300'
                                  }`}
                                >
                                  {m.label}
                                </button>
                              ))}
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-300">
                                Sensitivitas Remove BG ({headerBgTolerance})
                              </label>
                              <input
                                type="range"
                                min={15}
                                max={80}
                                step={2}
                                value={headerBgTolerance}
                                onChange={(e) => setHeaderBgTolerance(Number(e.target.value))}
                                className="w-full accent-[#0284C7]"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Page Color & Watermark Image */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold">Warna Background Halaman PDF</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={form.pdfTemplate.backgroundColor || '#FFFFFF'}
                            onChange={(e) => updatePdfTemplate({ backgroundColor: e.target.value })}
                            className="h-11 w-14 rounded-lg border border-slate-400/20 p-1 bg-[#0B1730] cursor-pointer"
                          />
                          <input
                            value={form.pdfTemplate.backgroundColor || '#FFFFFF'}
                            onChange={(e) => updatePdfTemplate({ backgroundColor: e.target.value })}
                            className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs font-mono uppercase"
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
                                  ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                                  : 'border-slate-400/20 bg-[#0B1220] text-slate-200 text-slate-300'
                              }`}
                            >
                              <span
                                className="w-3 h-3 rounded-full border border-slate-400/20"
                                style={{ backgroundColor: sw.hex }}
                              />
                              {sw.label}
                            </button>
                          ))}
                        </div>

                        <div className="rounded-xl border border-slate-400/16 bg-[#0B1220] p-3 space-y-1.5 mt-2">
                          <p className="text-[11px] font-bold text-white">
                            Watermark Status Pembayaran Invoice (Otomatis · Setengah Halaman A4)
                          </p>
                          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold text-center">
                            <span className="py-1 px-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
                              HIJAU = LUNAS
                            </span>
                            <span className="py-1 px-1.5 rounded-lg border border-amber-400/45 bg-amber-500/15 text-amber-300">
                              KUNING = SEBAGIAN
                            </span>
                            <span className="py-1 px-1.5 rounded-lg border border-rose-400/40 bg-rose-500/15 text-rose-300">
                              MERAH = BELUM BAYAR
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2.5 rounded-xl border border-slate-400/16 bg-[#0B1220]/80 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-bold text-white">
                            Background / Watermark Halaman PDF
                          </label>
                          <div className="flex items-center gap-1.5">
                            <label className="min-h-[36px] px-3 rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#132952]">
                              {processingPageBg ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Upload className="w-3.5 h-3.5" />
                              )}
                              <span>{processingPageBg ? 'Memproses...' : 'Upload Galeri'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={processingPageBg}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  void handleUploadPageBg(f);
                                }}
                                className="hidden"
                              />
                            </label>
                            {form.pdfTemplate.backgroundImage && (
                              <button
                                type="button"
                                onClick={() => {
                                  updatePdfTemplate({ backgroundImage: '' });
                                  setPageBgRawSource('');
                                }}
                                className="min-h-[36px] px-2 rounded-xl border border-rose-400/35 bg-[#0B1730] text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-rose-500/20"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pageBgAutoRemove}
                            onChange={(e) => setPageBgAutoRemove(e.target.checked)}
                            className="w-4 h-4 accent-[#0284C7]"
                          />
                          Auto Remove Background saat Upload Gambar
                        </label>

                        {form.pdfTemplate.backgroundImage ? (
                          <div className="space-y-2.5">
                            <div
                              className="h-28 rounded-xl border border-slate-400/20 overflow-hidden flex items-center justify-center relative"
                              style={CHECKERBOARD_BG_STYLE}
                            >
                              <img
                                src={form.pdfTemplate.backgroundImage}
                                alt="Preview Background Halaman PDF"
                                className="max-h-full max-w-full object-contain"
                              />
                              <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-semibold">
                                Transparan Siap PDF
                              </span>
                            </div>

                            <div className="rounded-lg bg-[#0B1220] border border-slate-400/16 p-2.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-[11px] font-bold text-white flex items-center gap-1">
                                  <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                                  Remove Background
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={processingPageBg}
                                    onClick={() => void handleRemovePageBgNow()}
                                    className="min-h-[32px] px-2.5 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-[#0369A1] disabled:opacity-50"
                                  >
                                    {processingPageBg ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Sparkles className="w-3 h-3" />
                                    )}
                                    Hapus BG
                                  </button>
                                  {pageBgRawSource && (
                                    <button
                                      type="button"
                                      disabled={processingPageBg}
                                      onClick={() => void handleRestorePageBgRaw()}
                                      className="min-h-[32px] px-2 rounded-lg border border-slate-400/20 text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-[#0B1220] disabled:opacity-50"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      Asli
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                {[
                                  { id: 'smart-edge' as const, label: 'Tepi Cerdas (Logo)' },
                                  { id: 'white-all' as const, label: 'Hapus Putih Global' },
                                ].map((m) => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    disabled={processingPageBg}
                                    onClick={() => {
                                      setPageBgRemoveMode(m.id);
                                      void handleRemovePageBgNow(m.id, pageBgTolerance);
                                    }}
                                    className={`min-h-[34px] px-2 rounded-lg border text-[10px] font-semibold ${
                                      pageBgRemoveMode === m.id
                                        ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                                        : 'border-slate-400/20 bg-[#0B1220] text-slate-200 text-slate-300'
                                    }`}
                                  >
                                    {m.label}
                                  </button>
                                ))}
                              </div>
                              <div>
                                <div className="flex items-center justify-between text-[10px] font-semibold text-slate-300">
                                  <span>Sensitivitas Hapus Background</span>
                                  <span className="font-mono text-cyan-300">{pageBgTolerance}</span>
                                </div>
                                <input
                                  type="range"
                                  min={15}
                                  max={80}
                                  step={2}
                                  value={pageBgTolerance}
                                  onChange={(e) => setPageBgTolerance(Number(e.target.value))}
                                  className="w-full accent-[#0284C7]"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold mb-1.5 text-slate-200">
                                Mode Gambar Background
                              </label>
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
                                      className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold ${
                                        active
                                          ? 'border-cyan-400/45 bg-sky-500/15 text-white'
                                          : 'border-slate-400/20 bg-[#0B1220] text-slate-200 text-slate-300'
                                      }`}
                                    >
                                      {modeOpt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold mb-1 text-slate-200">
                                Transparansi / Opasitas ({Math.round((form.pdfTemplate.backgroundOpacity ?? 0.15) * 100)}%)
                              </label>
                              <input
                                type="range"
                                min={0.05}
                                max={1}
                                step={0.05}
                                value={form.pdfTemplate.backgroundOpacity ?? 0.15}
                                onChange={(e) =>
                                  updatePdfTemplate({ backgroundOpacity: Number(e.target.value) })
                                }
                                className="w-full accent-[#0284C7]"
                              />
                            </div>
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400">
                            Belum ada gambar background halaman. Unggah logo/ornamen dari galeri — latar belakang akan otomatis dihapus jika opsi di atas aktif.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Submenu D: Live Interactive A4 Preview & Sample PDF Download */}
              {pdfSubTab === 'preview' && (
                <div className="rounded-xl border border-slate-400/16 bg-[#0B1220] p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-white">Live Preview Template PDF (A4)</p>
                      <p className="text-[11px] text-slate-400">
                        Pratinjau langsung margin, font, warna teks, header, dan background sebelum mencetak.
                      </p>
                    </div>
                    <div className="inline-flex rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-400 p-1 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setPreviewDocType('invoice')}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                          previewDocType === 'invoice'
                            ? 'bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white'
                            : 'text-slate-300 hover:bg-[#0B1220]'
                        }`}
                      >
                        Invoice Sewa
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDocType('contract')}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                          previewDocType === 'contract'
                            ? 'bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white'
                            : 'text-slate-300 hover:bg-[#0B1220]'
                        }`}
                      >
                        Surat Perjanjian
                      </button>
                    </div>
                  </div>

                  {previewDocType === 'invoice' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0B1220] border border-slate-400/16 px-3 py-2">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Uji Watermark Status Bayar (Setengah Halaman):
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            {
                              id: 'Lunas',
                              label: 'LUNAS (Hijau)',
                              activeCls: 'border-emerald-600 bg-emerald-600 text-white',
                              idleCls: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300',
                            },
                            {
                              id: 'Dibayar Sebagian',
                              label: 'DIBAYAR SEBAGIAN (Kuning)',
                              activeCls: 'border-yellow-500 bg-yellow-500 text-white',
                              idleCls: 'border-amber-400/35 bg-amber-500/15 text-amber-300',
                            },
                            {
                              id: 'Belum Bayar',
                              label: 'BELUM BAYAR (Merah)',
                              activeCls: 'border-red-600 bg-red-600 text-white',
                              idleCls: 'border-rose-400/35 bg-rose-500/15 text-rose-300',
                            },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setPreviewPayStatus(st.id)}
                            className={`min-h-[32px] px-2.5 rounded-lg border text-[10px] font-bold transition-colors ${
                              previewPayStatus === st.id ? st.activeCls : st.idleCls
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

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

                    const wmStyle =
                      previewPayStatus === 'Lunas'
                        ? {
                            text: 'LUNAS',
                            border: 'rgba(22, 163, 74, 0.34)',
                            color: 'rgba(22, 163, 74, 0.28)',
                            bg: 'rgba(34, 197, 94, 0.06)',
                          }
                        : previewPayStatus === 'Dibayar Sebagian'
                          ? {
                              text: 'DIBAYAR SEBAGIAN',
                              border: 'rgba(202, 138, 4, 0.42)',
                              color: 'rgba(202, 138, 4, 0.36)',
                              bg: 'rgba(250, 204, 21, 0.11)',
                            }
                          : {
                              text: 'BELUM BAYAR',
                              border: 'rgba(220, 38, 38, 0.34)',
                              color: 'rgba(220, 38, 38, 0.28)',
                              bg: 'rgba(239, 68, 68, 0.06)',
                            };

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

                        {previewDocType === 'invoice' && (
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[5] overflow-hidden">
                            <div
                              className="px-6 py-4 rounded-2xl border-4 text-center font-black tracking-widest uppercase select-none"
                              style={{
                                transform: 'rotate(-25deg)',
                                width: '78%',
                                borderColor: wmStyle.border,
                                color: wmStyle.color,
                                backgroundColor: wmStyle.bg,
                                fontSize: previewPayStatus === 'Dibayar Sebagian' ? '22px' : '30px',
                                lineHeight: 1.1,
                              }}
                            >
                              {wmStyle.text}
                            </div>
                          </div>
                        )}

                        <div className="relative z-10 space-y-3">
                          {previewDocType === 'invoice' ? (
                            <>
                              <div
                                className="relative rounded overflow-hidden"
                                style={{ backgroundColor: headerBg, color: headerText }}
                              >
                                {tpl.headerBackgroundImage && (
                                  <img
                                    src={tpl.headerBackgroundImage}
                                    alt="Header Background PDF"
                                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                                    style={{ opacity: tpl.headerBackgroundOpacity ?? 0.4 }}
                                  />
                                )}
                                <div className="relative z-10 p-3 flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {tpl.showLogo && form.companyLogo && (
                                      <img
                                        src={form.companyLogo}
                                        alt="Logo"
                                        className="w-9 h-9 rounded object-cover bg-white shrink-0"
                                      />
                                    )}
                                    <div className="min-w-0 space-y-0.5">
                                      <p
                                        className="font-bold truncate"
                                        style={{ fontSize: `${fontScale + 2.5}px` }}
                                      >
                                        {tpl.headerTitle || form.companyName}
                                      </p>
                                      <p className="text-[10px] font-bold opacity-95 truncate">
                                        {form.companyTagline || 'Freezer Rental Management — Solo Raya'}
                                      </p>
                                      <p className="text-[10px] font-bold opacity-90 leading-snug">
                                        {form.companyAddress || '-'}
                                      </p>
                                      <p className="text-[10px] font-bold opacity-95">
                                        Telp/WA: {form.companyPhone || '-'}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <p className="font-bold" style={{ fontSize: `${fontScale + 1.5}px` }}>
                                      INVOICE SEWA
                                    </p>
                                    <p className="text-[10px] font-bold opacity-95">INV/SAF/2026/0001</p>
                                  </div>
                                </div>
                                <div className="relative z-10 h-1 w-full" style={{ backgroundColor: accent }} />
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
                                  <p>Status Bayar: {previewPayStatus}</p>
                                </div>
                              </div>

                              <div className="rounded border overflow-hidden" style={{ borderColor: accent }}>
                                <div
                                  className="grid grid-cols-4 px-2 py-1.5 font-bold bg-slate-100/80 text-[10px]"
                                  style={{ color: headerBg }}
                                >
                                  <span className="col-span-2">Unit Freezer</span>
                                  <span>Durasi</span>
                                  <span className="text-right">Harga</span>
                                </div>
                                <div className="grid grid-cols-4 px-2 py-1.5 border-t border-slate-200 bg-white/60 text-[10px]">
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
                              <div className="relative rounded overflow-hidden text-center space-y-1 p-2">
                                {tpl.headerBackgroundImage && (
                                  <img
                                    src={tpl.headerBackgroundImage}
                                    alt="Header Background Surat Perjanjian"
                                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                                    style={{ opacity: tpl.headerBackgroundOpacity ?? 0.4 }}
                                  />
                                )}
                                <div className="relative z-10 flex items-center justify-center gap-2">
                                  {tpl.showLogo && form.companyLogo && (
                                    <img
                                      src={form.companyLogo}
                                      alt="Logo"
                                      className="w-8 h-8 rounded object-cover border border-slate-200 bg-white"
                                    />
                                  )}
                                  <div className="space-y-0.5">
                                    <p
                                      className="font-bold tracking-wide"
                                      style={{ color: headerBg, fontSize: `${fontScale + 2.5}px` }}
                                    >
                                      {tpl.contractTitle || 'SURAT PERJANJIAN SEWA FREEZER'}
                                    </p>
                                    <p className="text-[10px] font-bold" style={{ color: mutedText }}>
                                      {tpl.headerTitle || form.companyName} — No. Ref: INV/SAF/2026/0001
                                    </p>
                                    <p className="text-[10px] font-bold" style={{ color: mutedText }}>
                                      {form.companyAddress || '-'}
                                    </p>
                                    <p className="text-[10px] font-bold" style={{ color: mutedText }}>
                                      Telp/WA: {form.companyPhone || '-'}
                                    </p>
                                  </div>
                                </div>
                                <div className="relative z-10 pt-1 space-y-0.5">
                                  <div className="h-[2px] w-full" style={{ backgroundColor: accent }} />
                                  <div className="h-[1px] w-full" style={{ backgroundColor: headerBg }} />
                                </div>
                              </div>

                              <div className="space-y-2 text-[10px] leading-relaxed">
                                <p>Pada hari ini, yang bertanda tangan di bawah ini:</p>
                                <div>
                                  <p className="font-bold" style={{ color: headerBg }}>
                                    PIHAK PERTAMA (Pemilik):
                                  </p>
                                  <p className="pl-2">
                                    {form.companyName} ({form.ownerName})
                                  </p>
                                </div>
                                <div>
                                  <p className="font-bold" style={{ color: headerBg }}>
                                    PIHAK KEDUA (Penyewa):
                                  </p>
                                  <p className="pl-2">Budi Santoso · NIK 3372011205880001</p>
                                </div>
                                <div>
                                  <p className="font-bold" style={{ color: headerBg }}>
                                    PASAL &amp; KETENTUAN PERJANJIAN:
                                  </p>
                                  <p className="pl-2 line-clamp-2">
                                    1.{' '}
                                    {(form.contractClauses || [])[0] ||
                                      'Penyewa wajib menjaga kebersihan dan keamanan unit freezer.'}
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
                      <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Margin aktif: Atas {form.pdfTemplate.marginTopMm ?? form.pdfTemplate.marginMm}mm · Bawah{' '}
                        {form.pdfTemplate.marginBottomMm ?? form.pdfTemplate.marginMm}mm · Kiri{' '}
                        {form.pdfTemplate.marginLeftMm ?? form.pdfTemplate.marginMm}mm · Kanan{' '}
                        {form.pdfTemplate.marginRightMm ?? form.pdfTemplate.marginMm}mm
                      </p>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-100 cursor-pointer select-none">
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
                          const statusSnapshot = previewPayStatus;
                          const formSnapshot = form;
                          setPdfPreviewDoc({
                            title:
                              docKind === 'invoice'
                                ? `Pratinjau Contoh PDF Invoice — ${statusSnapshot}`
                                : 'Pratinjau Contoh Surat Perjanjian (A4)',
                            fileName:
                              docKind === 'invoice'
                                ? `Contoh_Invoice_${statusSnapshot.replace(/\s+/g, '_')}_A4.pdf`
                                : 'Contoh_Perjanjian_Sewa_A4.pdf',
                            generate: async () => {
                              const clean = await prepareTransparentPdfSignatures({ settings: formSnapshot });
                              return generateSamplePdfPreview(docKind, clean.settings, statusSnapshot);
                            },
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
                          const statusSnapshot = previewPayStatus;
                          setDownloadingSample('invoice');
                          requestAnimationFrame(() => {
                            setTimeout(async () => {
                              try {
                                const clean = await prepareTransparentPdfSignatures({ settings: form });
                                generateSamplePdf('invoice', clean.settings, 'download', statusSnapshot);
                                notify(`Contoh PDF Invoice (${statusSnapshot}) berhasil diunduh.`, 'success');
                              } catch {
                                notify('Gagal membuat contoh PDF Invoice.', 'error');
                              } finally {
                                setDownloadingSample(null);
                              }
                            }, 40);
                          });
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-cyan-400/45 bg-cyan-500/15 text-cyan-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-500/20 disabled:opacity-60"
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
                            setTimeout(async () => {
                              try {
                                const clean = await prepareTransparentPdfSignatures({ settings: form });
                                generateSamplePdf('contract', clean.settings, 'download');
                                notify('Contoh PDF Surat Perjanjian berhasil diunduh.', 'success');
                              } catch {
                                notify('Gagal membuat contoh PDF Surat Perjanjian.', 'error');
                              } finally {
                                setDownloadingSample(null);
                              }
                            }, 40);
                          });
                        }}
                        className="min-h-[40px] px-3 rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0284C7] disabled:opacity-60"
                      >
                        {downloadingSample === 'contract' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {downloadingSample === 'contract'
                          ? 'Membuat Perjanjian...'
                          : 'Unduh Contoh Perjanjian'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. METODE PEMBAYARAN */}
          {activeMenu === 'payment' && (
            <div className="space-y-5">
              {/* Submenu Tabs */}
              <div className="inline-flex flex-wrap gap-1.5 rounded-xl bg-[#0B1220] border border-slate-400/15 p-1.5">
                <button
                  type="button"
                  onClick={() => setPaymentSubTab('bank')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    paymentSubTab === 'bank'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  Rekening Bank ({(form.paymentMethods.banks || []).length})
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentSubTab('qris_cash')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    paymentSubTab === 'qris_cash'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  QRIS &amp; Tunai
                </button>
              </div>

              {paymentSubTab === 'bank' ? (
                <div className="space-y-3">
                  {(form.paymentMethods.banks || []).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-400/20 p-4 text-xs text-slate-400">
                      Belum ada rekening bank terdaftar. Tambahkan rekening bank di bawah agar tampil di Invoice PDF.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(form.paymentMethods.banks || []).map((b, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl border border-slate-400/16 flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-100">
                              {b.bankName} — <span className="font-mono">{b.accountNumber}</span>
                            </p>
                            <p className="text-slate-400">a.n {b.accountHolder}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                paymentMethods: {
                                  ...prev.paymentMethods,
                                  banks: (prev.paymentMethods.banks || []).filter((_, idx) => idx !== i),
                                },
                              }))
                            }
                            className="min-h-[36px] px-2.5 rounded-lg text-rose-300 font-semibold hover:bg-rose-500/20"
                          >
                            Hapus
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      value={newBank.bankName}
                      onChange={(e) => setNewBank((prev) => ({ ...prev, bankName: e.target.value }))}
                      placeholder="Nama Bank (BCA/BRI)"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs"
                    />
                    <input
                      value={newBank.accountNumber}
                      onChange={(e) => setNewBank((prev) => ({ ...prev, accountNumber: e.target.value }))}
                      placeholder="No. Rekening"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs font-mono"
                    />
                    <input
                      value={newBank.accountHolder}
                      onChange={(e) => setNewBank((prev) => ({ ...prev, accountHolder: e.target.value }))}
                      placeholder="Atas Nama"
                      className="min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newBank.bankName || !newBank.accountNumber) return;
                        const bankToAdd = { ...newBank };
                        setForm((prev) => ({
                          ...prev,
                          paymentMethods: {
                            ...prev.paymentMethods,
                            banks: [...(prev.paymentMethods.banks || []), bankToAdd],
                          },
                        }));
                        setNewBank({ bankName: '', accountNumber: '', accountHolder: '' });
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white text-xs font-semibold hover:bg-[#0284C7]"
                    >
                      + Tambah Rekening
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="inline-flex items-center gap-2 min-h-[36px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.paymentMethods.cashEnabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm((prev) => ({
                            ...prev,
                            paymentMethods: { ...prev.paymentMethods, cashEnabled: checked },
                          }));
                        }}
                        className="w-4 h-4 accent-[#0284C7]"
                      />
                      Aktifkan Pembayaran Tunai
                    </label>
                    <label className="inline-flex items-center gap-2 min-h-[36px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.paymentMethods.qrisEnabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm((prev) => ({
                            ...prev,
                            paymentMethods: { ...prev.paymentMethods, qrisEnabled: checked },
                          }));
                        }}
                        className="w-4 h-4 accent-[#0284C7]"
                      />
                      Aktifkan QRIS (Tampil di Invoice PDF)
                    </label>
                  </div>

                  {form.paymentMethods.qrisEnabled && (
                    <PhotoUploader
                      labels={['Gambar QRIS Pembayaran']}
                      values={[form.paymentMethods.qrisImage]}
                      onChange={([qr]) =>
                        setForm((prev) => ({
                          ...prev,
                          paymentMethods: { ...prev.paymentMethods, qrisImage: qr || '' },
                        }))
                      }
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* 6. NOTIFIKASI */}
          {activeMenu === 'notifications' && (
            <div className="space-y-4">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-100 min-h-[36px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.notifications.enabled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setForm((prev) => ({
                      ...prev,
                      notifications: { ...prev.notifications, enabled: checked },
                    }));
                  }}
                  className="w-4 h-4 accent-[#0284C7]"
                />
                Aktifkan pengingat jatuh tempo browser
              </label>

              <div className="max-w-xs">
                <label className="block text-xs font-semibold mb-1">
                  Ingatkan H-{form.notifications.remindDaysBefore || 3} sebelum jatuh tempo
                </label>
                <NominalInput
                  min={1}
                  max={14}
                  value={form.notifications.remindDaysBefore}
                  onChange={(val) =>
                    setForm((prev) => ({
                      ...prev,
                      notifications: {
                        ...prev.notifications,
                        remindDaysBefore: val,
                      },
                    }))
                  }
                  placeholder="3"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs font-mono tabular-nums"
                />
              </div>

              <div className="pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sendBrowserNotification(
                      'Tes Notifikasi SEWAin Aja Freezer SOC',
                      'Notifikasi pintar aktif untuk jadwal jatuh tempo penyewaan.'
                    );
                    notify(
                      res.ok ? 'Notifikasi tes berhasil dikirim.' : res.reason || 'Ditolak.',
                      res.ok ? 'success' : 'warning'
                    );
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-cyan-400/45 text-cyan-300 text-xs font-semibold hover:bg-sky-500/20"
                >
                  Tes Izin &amp; Notifikasi Browser
                </button>
              </div>
            </div>
          )}

          {/* 7. IMAGE QUALITY */}
          {activeMenu === 'image_quality' && (
            <div className="space-y-5">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-100">Dimensi Maksimal Foto</span>
                  <span className="font-mono tabular-nums font-bold text-cyan-300">
                    {form.photoCompression.maxDimensionPx} px
                  </span>
                </div>
                <input
                  type="range"
                  min={600}
                  max={1400}
                  step={100}
                  value={form.photoCompression.maxDimensionPx}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setForm((prev) => ({
                      ...prev,
                      photoCompression: {
                        ...prev.photoCompression,
                        maxDimensionPx: val,
                      },
                    }));
                  }}
                  className="w-full accent-[#0284C7]"
                />
                <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                  <span>600 px (Hemat)</span>
                  <span>1000 px (Standar)</span>
                  <span>1400 px (Detail)</span>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-100">Kualitas Kompresi JPEG</span>
                  <span className="font-mono tabular-nums font-bold text-cyan-300">
                    {Math.round(form.photoCompression.quality * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={0.9}
                  step={0.05}
                  value={form.photoCompression.quality}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setForm((prev) => ({
                      ...prev,
                      photoCompression: {
                        ...prev.photoCompression,
                        quality: val,
                      },
                    }));
                  }}
                  className="w-full accent-[#0284C7]"
                />
                <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                  <span>40% (Ringan)</span>
                  <span>70% (Seimbang)</span>
                  <span>90% (Tajam)</span>
                </div>
              </div>
            </div>
          )}

          {/* 8. IMPORT EXPORT DATA */}
          {activeMenu === 'import_export' && (
            <div className="space-y-5">
              {/* Submenu Tabs */}
              <div className="inline-flex flex-wrap gap-1.5 rounded-xl bg-[#0B1220] border border-slate-400/15 p-1.5">
                <button
                  type="button"
                  onClick={() => setImportExportSubTab('export')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    importExportSubTab === 'export'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  Export Data Excel (XLSX)
                </button>
                <button
                  type="button"
                  onClick={() => setImportExportSubTab('import')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    importExportSubTab === 'import'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  Smart Import Excel / CSV
                </button>
              </div>

              {importExportSubTab === 'export' ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-300">
                    Ekspor daftar unit freezer atau data pelanggan ke format Excel (.xlsx) untuk pelaporan dan pengeditan massal.
                  </p>
                  <div className="flex flex-wrap gap-2.5">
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
                      className="min-h-[42px] px-4 rounded-xl border border-slate-400/20 text-xs font-semibold text-slate-100 inline-flex items-center gap-2 hover:bg-[#0B1220] tabular-nums"
                    >
                      <Download className="w-4 h-4 text-emerald-300" />
                      Export Unit XLSX ({data.freezer_units.length})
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
                      className="min-h-[42px] px-4 rounded-xl border border-slate-400/20 text-xs font-semibold text-slate-100 inline-flex items-center gap-2 hover:bg-[#0B1220] tabular-nums"
                    >
                      <Download className="w-4 h-4 text-cyan-300" />
                      Export Pelanggan XLSX ({data.customers.length})
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-xs text-slate-300">
                    Unggah file .xlsx, .xls, atau .csv — sistem otomatis mendeteksi data duplikat berdasarkan Kode Unit atau NIK sebelum menyimpan.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <select
                      value={importTarget}
                      onChange={(e) => {
                        setImportTarget(e.target.value as 'units' | 'customers');
                        setImportPreview(null);
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-400/20 text-xs bg-[#0B1730]"
                    >
                      <option value="units">Import Data Unit (Cek duplikat Kode Unit)</option>
                      <option value="customers">Import Pelanggan (Cek duplikat NIK)</option>
                    </select>
                    <label className="min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#0369A1]">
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
                    <div className="rounded-xl bg-sky-500/15 border border-sky-400/30 p-4 text-xs space-y-2.5">
                      <p className="font-bold text-white tabular-nums">
                        Hasil Deteksi: {importPreview.newCount} data baru · {importPreview.dupCount} duplikat ditemukan
                      </p>
                      {importPreview.dupCount > 0 && (
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={updateDuplicates}
                            onChange={(e) => setUpdateDuplicates(e.target.checked)}
                            className="w-4 h-4 accent-[#0284C7]"
                          />
                          Timpa / perbarui data duplikat (jika tidak dicentang, duplikat dilewati)
                        </label>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleConfirmImport}
                          className="min-h-[40px] px-4 rounded-xl bg-[#0284C7] text-white font-semibold hover:bg-[#0369A1]"
                        >
                          Jalankan Import
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportPreview(null)}
                          className="min-h-[40px] px-3.5 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-400 font-semibold hover:bg-[#0B1220]"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 9. BACKUP DATA */}
          {activeMenu === 'backup' && (
            <div className="space-y-5">
              {/* Submenu Tabs */}
              <div className="inline-flex flex-wrap gap-1.5 rounded-xl bg-[#0B1220] border border-slate-400/15 p-1.5">
                <button
                  type="button"
                  onClick={() => setBackupSubTab('archive')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    backupSubTab === 'archive'
                      ? 'bg-sky-500/15 border-sky-400 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)]'
                      : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  Backup &amp; Restore JSON/ZIP
                </button>
                <button
                  type="button"
                  onClick={() => setBackupSubTab('audit')}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors tabular-nums ${
                    backupSubTab === 'audit'
                      ? 'bg-[#0B1730] text-white shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Audit Log ({data.backup_audit_logs.length})
                </button>
              </div>

              {backupSubTab === 'archive' ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-300">
                    Buat cadangan penuh seluruh data aplikasi dalam format JSON atau arsip ZIP lengkap dengan verifikasi checksum SHA-256.
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleCreateBackup('json')}
                      className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0284C7]"
                    >
                      <Download className="w-4 h-4" />
                      Unduh Backup JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCreateBackup('zip')}
                      className="min-h-[42px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0369A1]"
                    >
                      <Download className="w-4 h-4" />
                      Unduh Backup ZIP + SHA-256
                    </button>
                    <label className="min-h-[42px] px-4 rounded-xl border border-slate-400/20 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#0B1220]">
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
                </div>
              ) : (
                <div className="space-y-2">
                  {data.backup_audit_logs.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-400/20 p-4 text-xs text-slate-400">
                      Belum ada riwayat aktivitas backup atau restore.
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto divide-y divide-white/10 rounded-xl border border-slate-400/16 text-xs">
                      {data.backup_audit_logs
                        .slice()
                        .sort((a, b) => (b.clientCreatedAt || '').localeCompare(a.clientCreatedAt || ''))
                        .slice(0, 15)
                        .map((log) => (
                          <div key={log.id} className="p-3 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-100">
                                {log.action} · <span className="text-slate-400 font-normal">{log.detail}</span>
                              </p>
                              {log.checksum && (
                                <p className="font-mono text-[10px] text-slate-400 truncate">
                                  SHA-256: {log.checksum}
                                </p>
                              )}
                            </div>
                            <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                              {formatDateId(log.clientCreatedAt)}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 10. RESET */}
          {activeMenu === 'reset' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-300">
                Tindakan ini menghapus data lokal IndexedDB dan Firestore sesuai ruang lingkup yang dipilih. Lakukan backup terlebih dahulu. Untuk semua opsi reset di atas, masukkan angka <span className="font-mono font-bold text-rose-300">12345</span> untuk konfirmasi.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: 'settings', label: 'Reset Pengaturan Saja' },
                  { id: 'customers', label: 'Reset Data Pelanggan' },
                  { id: 'units', label: 'Reset Data Unit Freezer' },
                  { id: 'customers_units', label: 'Reset Pelanggan & Unit' },
                  { id: 'transactions', label: 'Reset Transaksi & Pengembalian' },
                  { id: 'all', label: 'Hapus Semua Data' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={resetting}
                    onClick={() => setResetScope(opt.id as FactoryResetScope)}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold disabled:opacity-60 transition-colors ${
                      resetScope === opt.id
                        ? 'border-[#EF4444] bg-rose-500/15 text-rose-300'
                        : 'border-slate-400/16 text-slate-300 hover:bg-[#0B1220]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
                <input
                  type="text"
                  inputMode="numeric"
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  disabled={resetting}
                  placeholder={`Ketik angka "${FACTORY_RESET_CONFIRM_CODE}"`}
                  aria-label="Kode konfirmasi reset"
                  className="flex-1 min-h-[44px] px-3 rounded-xl border border-rose-400/40 text-xs font-mono tabular-nums disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleFactoryReset}
                  className="min-h-[44px] px-4 rounded-xl bg-[#EF4444] text-white text-xs font-semibold hover:bg-red-600 whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {resetting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {resetting ? 'Mereset Data...' : 'Eksekusi Reset'}
                </button>
              </div>
            </div>
          )}

          {/* Footer Save Bar on Config Sections */}
          {currentMenuMeta.isConfig && (
            <div className="pt-4 border-t border-slate-400/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-[11px] text-[#94A3B8] flex items-center gap-2 leading-relaxed">
                <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
                Perubahan di semua menu pengaturan disimpan sementara hingga Anda menekan Simpan Pengaturan.
              </p>
              <button
                type="button"
                onClick={handleSaveAllSettings}
                className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/40 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-[0_0_18px_rgba(56,189,248,0.32)] transition-all whitespace-nowrap self-end sm:self-auto cursor-pointer"
              >
                <Save className="w-4 h-4" />
                Simpan Pengaturan
              </button>
            </div>
          )}
        </div>
      </div>

      <PdfPreviewModal doc={pdfPreviewDoc} onClose={() => setPdfPreviewDoc(null)} />
    </div>
  );
};
