import React, { useState } from 'react';
import { Camera, Trash2, Upload, ZoomIn, X } from 'lucide-react';
import { compressImageFile } from '../utils/imageCompress';
import { useApp } from '../context/AppContext';
import { generateId } from '../utils/format';

interface PhotoUploaderProps {
  labels: string[];
  values: string[];
  onChange: (nextValues: string[]) => void;
  entityType?: string;
  entityId?: string;
  maxBytes?: number;
}

export const PhotoUploader: React.FC<PhotoUploaderProps> = ({
  labels,
  values,
  onChange,
  entityType,
  entityId,
  maxBytes,
}) => {
  const { settings, upsertRecord, user, notify } = useApp();
  const [busySlot, setBusySlot] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const handleFileChange = async (idx: number, file?: File) => {
    if (!file) return;
    setBusySlot(idx);
    try {
      const effectiveMaxBytes =
        maxBytes ?? (labels.length >= 3 ? 115_000 : 135_000);
      const compressed = await compressImageFile(file, {
        maxDimensionPx: settings.photoCompression?.maxDimensionPx || 900,
        quality: settings.photoCompression?.quality || 0.72,
        maxBytes: effectiveMaxBytes,
      });
      if (!compressed.dataUrl.startsWith('data:image/')) {
        throw new Error('Format foto tidak valid untuk penyimpanan cloud permanen.');
      }
      const next = [...labels.map((_, i) => values[i] || '')];
      next[idx] = compressed.dataUrl;
      onChange(next);

      if (user && entityType && entityId) {
        upsertRecord('photo_metadata', {
          id: generateId('photo'),
          userId: user.uid,
          entityType,
          entityId,
          slotName: labels[idx],
          mimeType: compressed.mimeType,
          sizeBytes: compressed.sizeBytes,
          width: compressed.width,
          height: compressed.height,
        }).catch(() => {});
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses foto.', 'error');
    } finally {
      setBusySlot(null);
    }
  };

  const handleRemove = (idx: number) => {
    const next = [...labels.map((_, i) => values[i] || '')];
    next[idx] = '';
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <div className={`grid gap-3 ${labels.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {labels.map((slotLabel, idx) => {
          const imgVal = values[idx] || '';
          const isLoading = busySlot === idx;

          return (
            <div
              key={slotLabel}
              className="rounded-xl border border-slate-400/20 bg-[#0B1220] p-3 flex flex-col gap-2.5"
            >
              <span className="text-xs font-semibold text-[#F8FAFC] truncate">{slotLabel}</span>

              {imgVal ? (
                <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#060C18] border border-slate-400/15">
                  <img
                    src={imgVal}
                    alt={slotLabel}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2.5 right-2.5 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(imgVal)}
                      className="min-h-[38px] min-w-[38px] rounded-xl bg-[#0B1220]/85 backdrop-blur-sm border border-white/15 text-white flex items-center justify-center hover:bg-[#142038] shadow-md transition-colors cursor-pointer"
                      aria-label="Perbesar foto"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(idx)}
                      className="min-h-[38px] min-w-[38px] rounded-xl bg-rose-600/95 border border-rose-400/40 text-white flex items-center justify-center hover:bg-rose-500 shadow-md transition-colors cursor-pointer"
                      aria-label="Hapus foto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="aspect-[4/3] w-full rounded-lg border border-dashed border-sky-400/30 bg-[#0D1A35]/70 flex flex-col items-center justify-center p-2 text-center gap-2">
                  {isLoading ? (
                    <span className="text-xs text-cyan-300 font-medium">Mengompresi...</span>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <label className="min-h-[40px] px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-sky-500">
                        <Camera className="w-3.5 h-3.5" />
                        Kamera
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.currentTarget.value = '';
                            handleFileChange(idx, f);
                          }}
                        />
                      </label>
                      <label className="min-h-[40px] px-3 py-1.5 rounded-lg border border-sky-400/30 bg-white/[0.06] text-sky-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-white/[0.12]">
                        <Upload className="w-3.5 h-3.5" />
                        Galeri
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.currentTarget.value = '';
                            handleFileChange(idx, f);
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewUrl(null)}
              className="absolute -top-12 right-0 min-h-[44px] min-w-[44px] rounded-xl bg-white/15 text-white flex items-center justify-center"
              aria-label="Tutup pratinjau"
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={previewUrl}
              alt="Pratinjau foto"
              referrerPolicy="no-referrer"
              className="w-full max-h-[80vh] object-contain rounded-xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
