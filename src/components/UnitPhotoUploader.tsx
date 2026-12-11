import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Columns2,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  estimateDataUrlBytes,
  formatFileSizeShort,
  prepareOriginalUnitPhoto,
  removeUnitBackgroundAI,
  type UnitPhotoProgress,
} from '../utils/unitPhotoBgRemove';
import { useApp } from '../context/AppContext';

export interface UnitPhotoDraftValue {
  fotoUnitTransparent: string;
  fotoUnitOriginal: string;
  fotoUnitActiveMode: 'transparent' | 'original' | '';
  fotoUnitBgRemoved: boolean;
}

interface UnitPhotoUploaderProps {
  unitLabel?: string;
  value: UnitPhotoDraftValue;
  onChange: (next: UnitPhotoDraftValue) => void;
  onError?: (message: string) => void;
  onSuccess?: (message: string) => void;
  compact?: boolean;
}

const DARK_CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, rgba(148,163,184,0.16) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.16) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.16) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.16) 75%)',
  backgroundSize: '14px 14px',
  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
  backgroundColor: '#0B1220',
};

/**
 * Clean freezer vector placeholder icon used on cards & empty preview states
 * when a unit does not yet have an uploaded photo.
 */
export const FreezerPlaceholderIcon: React.FC<{ className?: string }> = ({
  className = 'w-10 h-10',
}) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Chest freezer body */}
    <rect
      x="10"
      y="20"
      width="44"
      height="30"
      rx="5"
      fill="rgba(56,189,248,0.12)"
      stroke="rgba(56,189,248,0.55)"
      strokeWidth="2.2"
    />
    {/* Top lid */}
    <rect
      x="8"
      y="14"
      width="48"
      height="8"
      rx="3.5"
      fill="rgba(56,189,248,0.22)"
      stroke="rgba(125,211,252,0.75)"
      strokeWidth="2"
    />
    {/* Front handle */}
    <rect x="26" y="25" width="12" height="3" rx="1.5" fill="rgba(186,230,253,0.85)" />
    {/* Snowflake badge */}
    <path
      d="M32 33V43M27.5 35.5L36.5 40.5M36.5 35.5L27.5 40.5"
      stroke="rgba(56,189,248,0.85)"
      strokeWidth="2"
      strokeLinecap="round"
    />
    {/* Bottom wheels / feet */}
    <circle cx="17" cy="52.5" r="2.8" fill="rgba(148,163,184,0.8)" />
    <circle cx="47" cy="52.5" r="2.8" fill="rgba(148,163,184,0.8)" />
  </svg>
);

export const UnitPhotoUploader: React.FC<UnitPhotoUploaderProps> = ({
  unitLabel,
  value,
  onChange,
  onError,
  onSuccess,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRunIdRef = useRef<number>(0);
  const previousSnapshotRef = useRef<UnitPhotoDraftValue | null>(null);
  const pendingOriginalRef = useRef<string>('');
  const mountedRef = useRef<boolean>(true);

  const { settings } = useApp();
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<UnitPhotoProgress | null>(null);
  const [bgError, setBgError] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [showTransparencyGrid, setShowTransparencyGrid] = useState(false);
  const [lastEngine, setLastEngine] = useState<string | null>(null);
  const [lastRawFileBytes, setLastRawFileBytes] = useState<number | null>(null);

  // Cleanly abort any in-flight AI background removal when closing the modal or switching units
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeRunIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const hasOriginal = Boolean(value.fotoUnitOriginal);
  const hasTransparent = Boolean(value.fotoUnitTransparent);
  const hasAnyPhoto = hasTransparent || hasOriginal;
  const effectiveMode: 'transparent' | 'original' =
    value.fotoUnitActiveMode === 'original' || !hasTransparent ? 'original' : 'transparent';

  const activePreviewSrc =
    effectiveMode === 'transparent' && hasTransparent
      ? value.fotoUnitTransparent
      : value.fotoUnitOriginal || value.fotoUnitTransparent;

  const isAbortErr = (err: unknown): boolean => {
    if (!err) return false;
    if (err instanceof DOMException && err.name === 'AbortError') return true;
    if (err instanceof Error && (err.name === 'AbortError' || err.message === 'ABORTED')) return true;
    return false;
  };

  const runRemoveBackgroundOnSource = async (
    source: Blob | string,
    originalBackupDataUrl: string,
    previousValue: UnitPhotoDraftValue,
    options?: { preferServerFallback?: boolean }
  ) => {
    // Cancel any prior in-flight job cleanly
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const runId = activeRunIdRef.current + 1;
    activeRunIdRef.current = runId;
    previousSnapshotRef.current = previousValue;
    pendingOriginalRef.current = originalBackupDataUrl;

    setProcessing(true);
    setBgError(null);
    setProgress({
      stage: 'prepare',
      percent: 12,
      message: 'Memulai AI Remove Background...',
    });

    try {
      const configuredQuality = settings.photoCompression?.quality || 0.72;
      const configuredMaxDim = settings.photoCompression?.maxDimensionPx || 720;
      const result = await removeUnitBackgroundAI(source, {
        signal: controller.signal,
        preferServerFallback: options?.preferServerFallback,
        maxDim: Math.min(520, configuredMaxDim),
        quality: Math.min(0.82, Math.max(0.62, configuredQuality + 0.04)),
        onProgress: (p) => {
          if (!mountedRef.current || activeRunIdRef.current !== runId) return;
          setProgress(p);
        },
      });

      if (!mountedRef.current || activeRunIdRef.current !== runId) return;

      setLastEngine(
        result.engine === 'imgly-isnet'
          ? 'AI Segmentasi Neural (Transparan Hemat Memori)'
          : 'AI Vision Segmentasi Server (Transparan Hemat Memori)'
      );
      onChange({
        fotoUnitTransparent: result.transparentPngDataUrl,
        fotoUnitOriginal: originalBackupDataUrl,
        fotoUnitActiveMode: 'transparent',
        fotoUnitBgRemoved: true,
      });
      onSuccess?.(
        `Background dihapus & foto otomatis dikompresi (${formatFileSizeShort(result.sizeBytes)}).`
      );
    } catch (err) {
      if (!mountedRef.current || activeRunIdRef.current !== runId) return;
      if (isAbortErr(err)) return;

      const msg =
        err instanceof Error
          ? err.message
          : 'Proses Remove Background gagal. Anda dapat menggunakan Foto Original atau coba lagi.';
      setBgError(msg);
      // Preserve uploaded original so user can immediately save it or retry
      if (originalBackupDataUrl && originalBackupDataUrl !== previousValue.fotoUnitOriginal) {
        onChange({
          fotoUnitTransparent: '',
          fotoUnitOriginal: originalBackupDataUrl,
          fotoUnitActiveMode: 'original',
          fotoUnitBgRemoved: false,
        });
      }
      onError?.(msg);
    } finally {
      if (mountedRef.current && activeRunIdRef.current === runId) {
        setProcessing(false);
        setProgress(null);
        abortControllerRef.current = null;
      }
    }
  };

  const handleFileSelected = async (file?: File) => {
    if (!file) return;
    const previousSnapshot: UnitPhotoDraftValue = { ...value };
    previousSnapshotRef.current = previousSnapshot;

    // Cancel any existing job before preparing the new file
    abortControllerRef.current?.abort();
    const prepRunId = activeRunIdRef.current + 1;
    activeRunIdRef.current = prepRunId;

    setBgError(null);
    setCompareMode(false);
    setProcessing(true);
    setProgress({
      stage: 'prepare',
      percent: 6,
      message: 'Mengompresi otomatis & membaca foto unit...',
    });

    try {
      const configuredMaxDim = settings.photoCompression?.maxDimensionPx || 720;
      const configuredQuality = settings.photoCompression?.quality || 0.72;
      const prepared = await prepareOriginalUnitPhoto(file, {
        maxBackupDim: Math.min(720, configuredMaxDim),
        quality: configuredQuality,
      });
      if (!mountedRef.current || activeRunIdRef.current !== prepRunId) return;

      setLastRawFileBytes(prepared.originalFileBytes);

      // Immediately show the auto-compressed uploaded photo in preview so user NEVER sees an empty box
      // and can already save or skip AI Remove Background at any moment.
      pendingOriginalRef.current = prepared.originalDataUrl;
      onChange({
        fotoUnitTransparent: '',
        fotoUnitOriginal: prepared.originalDataUrl,
        fotoUnitActiveMode: 'original',
        fotoUnitBgRemoved: false,
      });

      await runRemoveBackgroundOnSource(
        prepared.processingBlob,
        prepared.originalDataUrl,
        previousSnapshot
      );
    } catch (err) {
      if (!mountedRef.current || activeRunIdRef.current !== prepRunId) return;
      // Never erase old saved photo if new upload validation/reading fails!
      const msg = err instanceof Error ? err.message : 'Gagal membaca berkas foto.';
      setBgError(msg);
      onError?.(msg);
      setProcessing(false);
      setProgress(null);
    }
  };

  const handleSkipAiUseOriginal = () => {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setProcessing(false);
    setProgress(null);
    setBgError(null);

    const orig = pendingOriginalRef.current || value.fotoUnitOriginal;
    if (orig) {
      onChange({
        fotoUnitTransparent: value.fotoUnitTransparent && value.fotoUnitOriginal === orig ? value.fotoUnitTransparent : '',
        fotoUnitOriginal: orig,
        fotoUnitActiveMode: 'original',
        fotoUnitBgRemoved: Boolean(value.fotoUnitTransparent && value.fotoUnitOriginal === orig),
      });
    }
  };

  const handleCancelProcessing = () => {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setProcessing(false);
    setProgress(null);
    setBgError(null);

    if (previousSnapshotRef.current) {
      onChange(previousSnapshotRef.current);
      previousSnapshotRef.current = null;
    }
  };

  const handleReprocessBg = async (preferServerFallback = false) => {
    if (!value.fotoUnitOriginal) {
      onError?.('Tidak ada foto original untuk diproses ulang.');
      return;
    }
    await runRemoveBackgroundOnSource(value.fotoUnitOriginal, value.fotoUnitOriginal, value, {
      preferServerFallback,
    });
  };

  const handleUseOriginal = () => {
    if (!value.fotoUnitOriginal) return;
    setBgError(null);
    onChange({
      ...value,
      fotoUnitActiveMode: 'original',
    });
  };

  const handleUseTransparent = () => {
    if (!value.fotoUnitTransparent) return;
    onChange({
      ...value,
      fotoUnitActiveMode: 'transparent',
    });
  };

  const handleDeletePhoto = () => {
    activeRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setProcessing(false);
    setProgress(null);
    setBgError(null);
    setCompareMode(false);
    setLastEngine(null);
    setLastRawFileBytes(null);
    pendingOriginalRef.current = '';
    onChange({
      fotoUnitTransparent: '',
      fotoUnitOriginal: '',
      fotoUnitActiveMode: '',
      fotoUnitBgRemoved: false,
    });
  };

  return (
    <div className="rounded-2xl border border-slate-400/20 bg-[#0B1220] p-4 space-y-3.5">
      {/* Hidden File Inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          handleFileSelected(f);
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = '';
          handleFileSelected(f);
        }}
      />

      {/* Section Title */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs sm:text-sm font-bold text-[#F8FAFC] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
            Foto Asli Unit Freezer (AI Remove Background)
          </h4>
          <p className="text-[11px] text-[#94A3B8] mt-0.5 leading-relaxed">
            {unitLabel ? `Unit ${unitLabel} · ` : ''}
            Unggah foto asli (JPG/PNG/WEBP). AI menghapus latar belakang menjadi PNG transparan tanpa mengubah bentuk, merek, atau detail fisik freezer.
          </p>
        </div>

        {hasTransparent && !processing && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-semibold shrink-0">
            <CheckCircle2 className="w-3 h-3" />
            PNG Transparan Siap
          </span>
        )}
      </div>

      {/* Processing Progress Banner with Instant Skip & Cancel Actions */}
      {processing && progress && (
        <div className="rounded-xl border border-sky-400/35 bg-sky-500/10 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-sky-200">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" />
              {progress.message}
            </span>
            <span className="font-mono tabular-nums font-bold text-sky-300 shrink-0">
              {progress.percent}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all duration-300"
              style={{ width: `${Math.max(8, Math.min(100, progress.percent))}%` }}
            />
          </div>
          <p className="text-[10px] text-[#94A3B8]">
            Mempertahankan 100% bentuk asli, logo merek, handle, kaca, dan roda freezer.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {hasOriginal && (
              <button
                type="button"
                onClick={handleSkipAiUseOriginal}
                className="min-h-[34px] px-3 rounded-lg bg-[#16223A] hover:bg-[#1E2E4D] border border-sky-400/35 text-[11px] font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-sky-300" />
                Pakai Foto Original Saja
              </button>
            )}
            <button
              type="button"
              onClick={handleCancelProcessing}
              className="min-h-[34px] px-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-500/30 text-[11px] font-semibold text-slate-300 inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Error Banner with Explicit Fallback Options */}
      {bgError && !processing && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 space-y-2.5">
          <div className="flex items-start gap-2 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{bgError}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasOriginal && (
              <button
                type="button"
                onClick={handleUseOriginal}
                className="min-h-[38px] px-3 rounded-lg bg-[#16223A] hover:bg-[#1E2E4D] border border-slate-400/25 text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-sky-300" />
                Gunakan Foto Original
              </button>
            )}
            {hasOriginal && (
              <button
                type="button"
                onClick={() => handleReprocessBg(true)}
                className="min-h-[38px] px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Coba Lagi via AI Server
              </button>
            )}
          </div>
        </div>
      )}

      {/* Preview Stage */}
      {hasAnyPhoto ? (
        <div className="space-y-3">
          {compareMode && hasOriginal && hasTransparent ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-400/20 bg-[#111B2E] p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#94A3B8]">Foto Original</span>
                  {effectiveMode === 'original' && (
                    <span className="text-[10px] font-bold text-sky-300">Aktif</span>
                  )}
                </div>
                <div className="h-44 sm:h-48 w-full rounded-xl bg-[#080E1A] border border-slate-400/10 flex items-center justify-center p-2 overflow-hidden">
                  <img
                    src={value.fotoUnitOriginal}
                    alt="Foto Original Unit"
                    className="max-h-full max-w-full w-auto h-auto object-contain rounded-lg"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-sky-400/35 bg-[#111B2E] p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-sky-300">Hasil Remove BG (PNG Transparan)</span>
                  {effectiveMode === 'transparent' && (
                    <span className="text-[10px] font-bold text-emerald-400">Aktif</span>
                  )}
                </div>
                <div
                  style={showTransparencyGrid ? DARK_CHECKERBOARD_STYLE : undefined}
                  className={`h-44 sm:h-48 w-full rounded-xl border border-slate-400/10 flex items-center justify-center p-2.5 overflow-hidden ${
                    showTransparencyGrid ? '' : 'bg-[#111B2E]'
                  }`}
                >
                  <img
                    src={value.fotoUnitTransparent}
                    alt="Hasil Remove Background PNG Transparan"
                    className="max-h-full max-w-full w-auto h-auto object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)]"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div
              style={
                showTransparencyGrid && effectiveMode === 'transparent'
                  ? DARK_CHECKERBOARD_STYLE
                  : undefined
              }
              className={`relative rounded-xl border p-4 flex flex-col items-center justify-center min-h-[210px] overflow-hidden ${
                effectiveMode === 'transparent'
                  ? 'border-sky-400/30 bg-[#111B2E]'
                  : 'border-slate-400/20 bg-[#0D1628]'
              }`}
            >
              <img
                src={activePreviewSrc}
                alt={unitLabel ? `Foto ${unitLabel}` : 'Preview Foto Unit Freezer'}
                className={`max-h-[195px] max-w-full w-auto h-auto object-contain transition-all ${
                  effectiveMode === 'transparent'
                    ? 'drop-shadow-[0_12px_20px_rgba(0,0,0,0.58)]'
                    : 'rounded-lg'
                } ${processing ? 'opacity-80' : ''}`}
              />
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-[10px] text-[#94A3B8]">
                <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 font-semibold text-slate-200">
                  {processing
                    ? 'Foto Terkompresi · Menghapus Background...'
                    : effectiveMode === 'transparent'
                      ? 'Mode Aktif: Tanpa Background (Transparan)'
                      : 'Mode Aktif: Foto Original'}
                </span>
                {activePreviewSrc && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-400/25 font-semibold text-emerald-300 tabular-nums">
                    {(() => {
                      const activeBytes = estimateDataUrlBytes(activePreviewSrc);
                      if (lastRawFileBytes && lastRawFileBytes > activeBytes * 1.15) {
                        const savedPct = Math.min(
                          99,
                          Math.max(1, Math.round((1 - activeBytes / lastRawFileBytes) * 100))
                        );
                        return `Auto-Kompres: ${formatFileSizeShort(lastRawFileBytes)} → ${formatFileSizeShort(activeBytes)} (-${savedPct}%)`;
                      }
                      return `Ukuran Ringan: ${formatFileSizeShort(activeBytes)}`;
                    })()}
                  </span>
                )}
                {lastEngine && effectiveMode === 'transparent' && !processing && (
                  <span className="text-sky-300/90">{lastEngine}</span>
                )}
              </div>
            </div>
          )}

          {/* Mode & Comparison Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {hasOriginal && hasTransparent && (
              <>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => setCompareMode((v) => !v)}
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    compareMode
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#131F35] border-slate-400/20 text-[#F8FAFC] hover:border-sky-400/40'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5 text-sky-400" />
                  {compareMode ? 'Tutup Perbandingan' : 'Bandingkan Original vs Hasil'}
                </button>

                <button
                  type="button"
                  disabled={processing}
                  onClick={
                    effectiveMode === 'transparent' ? handleUseOriginal : handleUseTransparent
                  }
                  className="min-h-[38px] px-3 rounded-xl border border-slate-400/20 bg-[#131F35] hover:border-sky-400/40 text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-cyan-300" />
                  {effectiveMode === 'transparent'
                    ? 'Pakai Foto Original'
                    : 'Pakai PNG Transparan'}
                </button>
              </>
            )}

            {hasTransparent && (
              <button
                type="button"
                disabled={processing}
                onClick={() => setShowTransparencyGrid((v) => !v)}
                className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  showTransparencyGrid
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-[#131F35] border-slate-400/20 text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {showTransparencyGrid ? 'Latar Kartu Gelap' : 'Cek Transparansi PNG'}
              </button>
            )}

            {hasOriginal && (
              <button
                type="button"
                disabled={processing}
                onClick={() => handleReprocessBg(false)}
                className="min-h-[38px] px-3 rounded-xl border border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {hasTransparent ? 'Proses Ulang Remove BG' : 'Remove Background AI'}
              </button>
            )}
          </div>

          {/* Replace / Delete Photo Row */}
          <div className="pt-2 border-t border-slate-400/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={processing}
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                Ganti (Kamera)
              </button>
              <button
                type="button"
                disabled={processing}
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-400/25 bg-[#131F35] hover:bg-[#1A2945] text-[#F8FAFC] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-sky-300" />
                Ganti (Galeri)
              </button>
            </div>
            <button
              type="button"
              disabled={processing}
              onClick={handleDeletePhoto}
              className="min-h-[40px] px-3 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Foto
            </button>
          </div>
        </div>
      ) : (
        /* Empty Upload Drop Zone */
        <div className="rounded-xl border border-dashed border-sky-400/30 bg-[#111B2E]/60 p-5 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-[#131F35] border border-sky-400/20 flex items-center justify-center">
            <FreezerPlaceholderIcon className="w-11 h-11" />
          </div>
          <div>
            <p className="text-xs sm:text-sm font-bold text-[#F8FAFC]">
              Belum Ada Foto Unit Freezer
            </p>
            <p className="text-[11px] text-[#94A3B8] mt-0.5 max-w-sm">
              Ambil foto langsung dari kamera HP atau pilih dari galeri (JPG, PNG, WEBP). Background otomatis dihapus AI menjadi PNG transparan.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={processing}
              onClick={() => cameraInputRef.current?.click()}
              className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-[0_0_16px_rgba(56,189,248,0.28)] disabled:opacity-50 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Ambil Foto (Kamera HP)
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => galleryInputRef.current?.click()}
              className="min-h-[44px] px-4 rounded-xl border border-slate-400/25 bg-[#131F35] hover:bg-[#1B2B47] text-[#F8FAFC] text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-sky-300" />
              Pilih dari Galeri
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
