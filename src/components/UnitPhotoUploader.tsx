import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  estimateDataUrlBytes,
  formatFileSizeShort,
  prepareUnitPhoto,
} from '../utils/unitPhoto';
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
  const activeRunIdRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  const { settings } = useApp();
  const [processing, setProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastRawFileBytes, setLastRawFileBytes] = useState<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeRunIdRef.current += 1;
    };
  }, []);

  const activePreviewSrc = (value.fotoUnitOriginal || value.fotoUnitTransparent || '').trim();
  const hasAnyPhoto = Boolean(activePreviewSrc);

  const handleFileSelected = async (file?: File) => {
    if (!file) return;
    const runId = activeRunIdRef.current + 1;
    activeRunIdRef.current = runId;

    setUploadError(null);
    setProcessing(true);

    try {
      const configuredMaxDim = settings.photoCompression?.maxDimensionPx || 720;
      const configuredQuality = settings.photoCompression?.quality || 0.72;
      const prepared = await prepareUnitPhoto(file, {
        maxDim: Math.min(720, configuredMaxDim),
        quality: configuredQuality,
      });
      if (!mountedRef.current || activeRunIdRef.current !== runId) return;

      setLastRawFileBytes(prepared.originalFileBytes);
      onChange({
        fotoUnitTransparent: '',
        fotoUnitOriginal: prepared.originalDataUrl,
        fotoUnitActiveMode: 'original',
        fotoUnitBgRemoved: false,
      });
      onSuccess?.(
        `Foto unit berhasil diproses & dikompresi (${formatFileSizeShort(prepared.compressedBytes)}).`
      );
    } catch (err) {
      if (!mountedRef.current || activeRunIdRef.current !== runId) return;
      const msg = err instanceof Error ? err.message : 'Gagal membaca berkas foto.';
      setUploadError(msg);
      onError?.(msg);
    } finally {
      if (mountedRef.current && activeRunIdRef.current === runId) {
        setProcessing(false);
      }
    }
  };

  const handleDeletePhoto = () => {
    activeRunIdRef.current += 1;
    setProcessing(false);
    setUploadError(null);
    setLastRawFileBytes(null);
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
            <ImageIcon className="w-4 h-4 text-sky-400 shrink-0" />
            Foto Asli Unit Freezer
          </h4>
          <p className="text-[11px] text-[#94A3B8] mt-0.5 leading-relaxed">
            {unitLabel ? `Unit ${unitLabel} · ` : ''}
            Unggah foto asli unit (JPG/PNG/WEBP). Foto otomatis dikompresi agar ringan dan tersimpan permanen.
          </p>
        </div>
      </div>

      {/* Compression Progress Banner */}
      {processing && (
        <div className="rounded-xl border border-sky-400/35 bg-sky-500/10 p-3 flex items-center gap-2 text-xs font-semibold text-sky-200">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" />
          <span>Mengompresi otomatis &amp; menyiapkan foto unit...</span>
        </div>
      )}

      {/* Error Banner */}
      {uploadError && !processing && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 flex items-start gap-2 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{uploadError}</span>
        </div>
      )}

      {/* Preview Stage */}
      {hasAnyPhoto ? (
        <div className="space-y-3">
          <div className="relative rounded-xl border border-slate-400/20 bg-[#0D1628] p-4 flex flex-col items-center justify-center min-h-[210px] overflow-hidden">
            <img
              src={activePreviewSrc}
              alt={unitLabel ? `Foto ${unitLabel}` : 'Preview Foto Unit Freezer'}
              className={`max-h-[195px] max-w-full w-auto h-auto object-contain rounded-lg transition-all ${
                processing ? 'opacity-80' : ''
              }`}
            />
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-[10px] text-[#94A3B8]">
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
            </div>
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
              Ambil foto langsung dari kamera HP atau pilih dari galeri (JPG, PNG, WEBP). Foto akan dikompresi otomatis.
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
