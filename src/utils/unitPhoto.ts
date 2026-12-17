import type { FreezerUnit } from '../types';

export interface PreparedUnitPhoto {
  originalDataUrl: string;
  width: number;
  height: number;
  originalFileBytes: number;
  compressedBytes: number;
}

export interface ResolvedUnitPhoto {
  src: string;
  hasPhoto: boolean;
}

const ALLOWED_MIME_SET = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXT_RE = /\.(jpe?g|png|webp)$/i;

let cachedWebpEncodeSupport: boolean | null = null;

function supportsWebpEncoding(): boolean {
  if (cachedWebpEncodeSupport !== null) return cachedWebpEncodeSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    const url = c.toDataURL('image/webp', 0.8);
    c.width = 0;
    c.height = 0;
    cachedWebpEncodeSupport = url.startsWith('data:image/webp');
  } catch {
    cachedWebpEncodeSupport = false;
  }
  return cachedWebpEncodeSupport;
}

export function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  const b64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.max(0, Math.round((b64Len * 3) / 4));
}

export function formatFileSizeShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore cleanup errors
  }
}

export function validateUnitPhotoFile(file: File): string | null {
  const mime = (file.type || '').toLowerCase();
  const extOk = ALLOWED_EXT_RE.test(file.name || '');
  if (!ALLOWED_MIME_SET.has(mime) && !extOk) {
    return 'Format foto tidak didukung. Gunakan JPG, JPEG, PNG, atau WEBP.';
  }
  if (file.size > 20 * 1024 * 1024) {
    return 'Ukuran foto terlalu besar (maksimal 20 MB).';
  }
  return null;
}

/**
 * Resolves the display photo for a freezer unit, preferring the standard original
 * unit photo and gracefully falling back to any legacy stored photo field so
 * previously saved units keep displaying their photos.
 */
export function resolveUnitDisplayPhoto(unit: Partial<FreezerUnit> | null | undefined): ResolvedUnitPhoto {
  if (!unit) {
    return { src: '', hasPhoto: false };
  }
  const original = (unit.fotoUnitOriginal || '').trim();
  if (original) {
    return { src: original, hasPhoto: true };
  }
  const legacyPrimary = (unit.fotoUnitTransparent || '').trim();
  if (legacyPrimary) {
    return { src: legacyPrimary, hasPhoto: true };
  }
  const legacySlot = (unit.fotoSlots || []).find((s) => Boolean(s && s.trim())) || '';
  if (legacySlot) {
    return { src: legacySlot, hasPhoto: true };
  }
  return { src: '', hasPhoto: false };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal membaca gambar.'));
    img.src = src;
  });
}

/**
 * Automatically compresses an uploaded unit photo into a lightweight WebP/JPEG
 * data URL (<= ~65 KB binary / 88K chars) so RAM, IndexedDB, and Cloud Sync
 * remain fast even with 100+ units.
 */
export async function prepareUnitPhoto(
  file: File,
  options?: { maxChars?: number; maxDim?: number; quality?: number }
): Promise<PreparedUnitPhoto> {
  const validationErr = validateUnitPhotoFile(file);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const maxChars = options?.maxChars ?? 88000;
  const maxDim = Math.min(720, Math.max(420, options?.maxDim ?? 680));
  const initialQuality = Math.min(0.8, Math.max(0.52, options?.quality ?? 0.72));

  const objectUrl = URL.createObjectURL(file);
  let canvas: HTMLCanvasElement | null = null;

  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = Math.max(1, img.naturalWidth || img.width);
    const naturalH = Math.max(1, img.naturalHeight || img.height);

    const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
    let outW = Math.max(1, Math.round(naturalW * scale));
    let outH = Math.max(1, Math.round(naturalH * scale));
    canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas browser tidak tersedia.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, outW, outH);

    const preferWebp = supportsWebpEncoding();
    const outMime = preferWebp ? 'image/webp' : 'image/jpeg';
    let quality = initialQuality;
    let originalDataUrl = canvas.toDataURL(outMime, quality);
    let attempts = 0;

    while (originalDataUrl.length > maxChars && attempts < 7) {
      if (quality > 0.46) {
        quality = Math.max(0.46, Number((quality - 0.08).toFixed(2)));
      } else {
        outW = Math.max(300, Math.round(outW * 0.82));
        outH = Math.max(300, Math.round(outH * 0.82));
        canvas.width = outW;
        canvas.height = outH;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, outW, outH);
      }
      originalDataUrl = canvas.toDataURL(outMime, quality);
      attempts += 1;
    }

    return {
      originalDataUrl,
      width: outW,
      height: outH,
      originalFileBytes: file.size,
      compressedBytes: estimateDataUrlBytes(originalDataUrl),
    };
  } finally {
    releaseCanvas(canvas);
    URL.revokeObjectURL(objectUrl);
  }
}
