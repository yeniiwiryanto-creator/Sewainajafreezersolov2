import type { FreezerUnit } from '../types';

export interface UnitPhotoProgress {
  stage: 'prepare' | 'model' | 'segment' | 'finalize' | 'fallback';
  percent: number;
  message: string;
}

export interface UnitBgRemovalResult {
  transparentPngDataUrl: string;
  engine: 'imgly-isnet' | 'gemini-vision-segment';
  width: number;
  height: number;
  transparentRatio: number;
  elapsedMs: number;
}

export interface ResolvedUnitPhoto {
  src: string;
  isTransparent: boolean;
  hasTransparent: boolean;
  hasOriginal: boolean;
  activeMode: 'transparent' | 'original' | 'legacy' | 'none';
}

const ALLOWED_MIME_SET = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXT_RE = /\.(jpe?g|png|webp)$/i;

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

export function resolveUnitDisplayPhoto(unit: Partial<FreezerUnit> | null | undefined): ResolvedUnitPhoto {
  if (!unit) {
    return { src: '', isTransparent: false, hasTransparent: false, hasOriginal: false, activeMode: 'none' };
  }
  const transparent = (unit.fotoUnitTransparent || '').trim();
  const original = (unit.fotoUnitOriginal || '').trim();
  const legacy = (unit.fotoSlots || []).find((s) => Boolean(s && s.trim())) || '';

  if (unit.fotoUnitActiveMode === 'original' && original) {
    return {
      src: original,
      isTransparent: false,
      hasTransparent: Boolean(transparent),
      hasOriginal: true,
      activeMode: 'original',
    };
  }
  if (transparent) {
    return {
      src: transparent,
      isTransparent: true,
      hasTransparent: true,
      hasOriginal: Boolean(original),
      activeMode: 'transparent',
    };
  }
  if (original) {
    return {
      src: original,
      isTransparent: false,
      hasTransparent: false,
      hasOriginal: true,
      activeMode: 'original',
    };
  }
  if (legacy) {
    return {
      src: legacy,
      isTransparent: false,
      hasTransparent: false,
      hasOriginal: false,
      activeMode: 'legacy',
    };
  }
  return { src: '', isTransparent: false, hasTransparent: false, hasOriginal: false, activeMode: 'none' };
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

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal mengonversi hasil gambar.'));
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

/**
 * Prepares two clean representations from an uploaded File:
 * - originalDataUrl: compressed original backup safely sized for Firestore Cloud Sync (<= ~170 KB)
 * - processingBlob: high-detail image (<= 1150px) fed into the AI segmentation model
 */
export async function prepareOriginalUnitPhoto(
  file: File,
  options?: { maxBackupChars?: number; maxBackupDim?: number; maxAiDim?: number }
): Promise<{ originalDataUrl: string; processingBlob: Blob; width: number; height: number }> {
  const validationErr = validateUnitPhotoFile(file);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const maxBackupChars = options?.maxBackupChars ?? 165000;
  const maxBackupDim = options?.maxBackupDim ?? 960;
  const maxAiDim = options?.maxAiDim ?? 1150;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = Math.max(1, img.naturalWidth || img.width);
    const naturalH = Math.max(1, img.naturalHeight || img.height);

    // 1. High-detail processing blob for AI segmentation
    const aiScale = Math.min(1, maxAiDim / Math.max(naturalW, naturalH));
    const aiW = Math.max(1, Math.round(naturalW * aiScale));
    const aiH = Math.max(1, Math.round(naturalH * aiScale));
    const aiCanvas = document.createElement('canvas');
    aiCanvas.width = aiW;
    aiCanvas.height = aiH;
    const aiCtx = aiCanvas.getContext('2d');
    if (!aiCtx) throw new Error('Canvas browser tidak tersedia.');
    aiCtx.drawImage(img, 0, 0, aiW, aiH);

    const processingBlob = await new Promise<Blob>((resolve, reject) => {
      aiCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal menyiapkan gambar untuk AI.'))),
        file.type === 'image/png' ? 'image/png' : 'image/jpeg',
        0.92
      );
    });

    // 2. Compressed original backup for Firestore storage & comparison
    const bakScale = Math.min(1, maxBackupDim / Math.max(naturalW, naturalH));
    let bakW = Math.max(1, Math.round(naturalW * bakScale));
    let bakH = Math.max(1, Math.round(naturalH * bakScale));
    const bakCanvas = document.createElement('canvas');
    bakCanvas.width = bakW;
    bakCanvas.height = bakH;
    const bakCtx = bakCanvas.getContext('2d');
    if (!bakCtx) throw new Error('Canvas browser tidak tersedia.');
    bakCtx.drawImage(img, 0, 0, bakW, bakH);

    let quality = 0.82;
    let originalDataUrl = bakCanvas.toDataURL('image/jpeg', quality);
    let attempts = 0;
    while (originalDataUrl.length > maxBackupChars && attempts < 6) {
      if (quality > 0.5) {
        quality -= 0.1;
      } else {
        bakW = Math.max(320, Math.round(bakW * 0.8));
        bakH = Math.max(320, Math.round(bakH * 0.8));
        bakCanvas.width = bakW;
        bakCanvas.height = bakH;
        bakCtx.drawImage(img, 0, 0, bakW, bakH);
      }
      originalDataUrl = bakCanvas.toDataURL('image/jpeg', quality);
      attempts += 1;
    }

    return { originalDataUrl, processingBlob, width: naturalW, height: naturalH };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Trims excess empty transparent borders cleanly (keeping a 4% breathing margin so lids, handles,
 * and wheels are NEVER cut), validates real alpha transparency, and fits PNG under Firestore budget.
 */
async function trimAndOptimizeTransparentPng(
  pngSource: Blob | string,
  options?: { maxDim?: number; maxChars?: number }
): Promise<{ dataUrl: string; width: number; height: number; transparentRatio: number }> {
  const maxDim = options?.maxDim ?? 680;
  const maxChars = options?.maxChars ?? 255000;

  const url = typeof pngSource === 'string' ? pngSource : URL.createObjectURL(pngSource);
  const shouldRevoke = typeof pngSource !== 'string';

  try {
    const img = await loadImageElement(url);
    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);

    const workCanvas = document.createElement('canvas');
    workCanvas.width = srcW;
    workCanvas.height = srcH;
    const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (!wCtx) throw new Error('Canvas tidak tersedia.');
    wCtx.clearRect(0, 0, srcW, srcH);
    wCtx.drawImage(img, 0, 0, srcW, srcH);

    const imgData = wCtx.getImageData(0, 0, srcW, srcH);
    const px = imgData.data;

    let minX = srcW;
    let minY = srcH;
    let maxX = -1;
    let maxY = -1;
    let transparentCount = 0;
    let opaqueCount = 0;
    const totalPixels = srcW * srcH;

    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const a = px[(y * srcW + x) * 4 + 3];
        if (a < 18) {
          transparentCount += 1;
        } else {
          if (a >= 120) opaqueCount += 1;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    const transparentRatio = transparentCount / Math.max(1, totalPixels);
    const opaqueRatio = opaqueCount / Math.max(1, totalPixels);

    if (maxX < minX || maxY < minY || opaqueRatio < 0.015) {
      throw new Error('Objek freezer tidak terdeteksi dengan jelas pada foto.');
    }
    if (transparentRatio < 0.025) {
      throw new Error('Background belum berhasil dipisahkan dari objek freezer.');
    }

    // Preserve generous 4% breathing padding so wheels, handles, and edges are never cropped
    const objW = maxX - minX + 1;
    const objH = maxY - minY + 1;
    const padX = Math.max(4, Math.round(objW * 0.04));
    const padY = Math.max(4, Math.round(objH * 0.04));

    const cropX = Math.max(0, minX - padX);
    const cropY = Math.max(0, minY - padY);
    const cropW = Math.min(srcW - cropX, objW + padX * 2);
    const cropH = Math.min(srcH - cropY, objH + padY * 2);

    const initialScale = Math.min(1, maxDim / Math.max(cropW, cropH));
    let outW = Math.max(1, Math.round(cropW * initialScale));
    let outH = Math.max(1, Math.round(cropH * initialScale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) throw new Error('Canvas output tidak tersedia.');
    oCtx.clearRect(0, 0, outW, outH);
    oCtx.drawImage(workCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    let dataUrl = outCanvas.toDataURL('image/png');
    let attempts = 0;
    while (dataUrl.length > maxChars && attempts < 5) {
      const ratio = Math.max(0.68, Math.sqrt((maxChars * 0.88) / dataUrl.length));
      outW = Math.max(240, Math.round(outW * ratio));
      outH = Math.max(240, Math.round(outH * ratio));
      outCanvas.width = outW;
      outCanvas.height = outH;
      oCtx.clearRect(0, 0, outW, outH);
      oCtx.drawImage(workCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
      dataUrl = outCanvas.toDataURL('image/png');
      attempts += 1;
    }

    return { dataUrl, width: outW, height: outH, transparentRatio };
  } finally {
    if (shouldRevoke) URL.revokeObjectURL(url);
  }
}

/**
 * Server-side non-generative fallback using Gemini Vision object contour segmentation.
 * Strictly masks the EXACT original photograph pixels using the AI polygon (zero generative redrawing).
 */
async function runServerVisionPolygonMask(
  inputDataUrl: string,
  onProgress?: (p: UnitPhotoProgress) => void
): Promise<{ dataUrl: string; width: number; height: number; transparentRatio: number }> {
  onProgress?.({
    stage: 'fallback',
    percent: 45,
    message: 'Menghubungkan ke server AI segmentasi freezer...',
  });

  const mimeMatch = inputDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  const res = await fetch('/api/remove-bg-segment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: inputDataUrl, mimeType }),
  });

  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    data?: {
      found?: boolean;
      confidence?: number;
      polygon?: number[][];
      box?: { ymin: number; xmin: number; ymax: number; xmax: number };
    };
  };

  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.error || 'Server AI segmentasi sedang sibuk. Silakan coba lagi atau gunakan foto original.');
  }

  const seg = json.data;
  if (!seg.found || !Array.isArray(seg.polygon) || seg.polygon.length < 6) {
    throw new Error('Objek freezer tidak terdeteksi oleh AI. Gunakan foto yang lebih jelas atau pilih Foto Original.');
  }

  onProgress?.({
    stage: 'finalize',
    percent: 82,
    message: 'Memisahkan objek freezer dari latar belakang (PNG transparan)...',
  });

  const img = await loadImageElement(inputDataUrl);
  const w = Math.max(1, img.naturalWidth || img.width);
  const h = Math.max(1, img.naturalHeight || img.height);

  // Build smooth alpha mask canvas from normalized 0..1000 AI polygon vertices
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mCtx = maskCanvas.getContext('2d');
  if (!mCtx) throw new Error('Canvas masker tidak tersedia.');

  mCtx.clearRect(0, 0, w, h);
  mCtx.beginPath();
  seg.polygon.forEach((pt, idx) => {
    const px = Math.max(0, Math.min(w, ((Number(pt?.[0]) || 0) / 1000) * w));
    const py = Math.max(0, Math.min(h, ((Number(pt?.[1]) || 0) / 1000) * h));
    if (idx === 0) mCtx.moveTo(px, py);
    else mCtx.lineTo(px, py);
  });
  mCtx.closePath();
  mCtx.fillStyle = '#000000';
  mCtx.filter = 'blur(1px)';
  mCtx.fill();

  // Apply mask directly to exact original photograph pixels (zero pixel regeneration)
  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) throw new Error('Canvas hasil tidak tersedia.');
  oCtx.clearRect(0, 0, w, h);
  oCtx.drawImage(img, 0, 0, w, h);
  oCtx.globalCompositeOperation = 'destination-in';
  oCtx.drawImage(maskCanvas, 0, 0, w, h);
  oCtx.globalCompositeOperation = 'source-over';

  const rawPng = outCanvas.toDataURL('image/png');
  return trimAndOptimizeTransparentPng(rawPng);
}

/**
 * Real Non-Generative AI Background Removal for commercial freezer / showcase photos.
 * 1. Primary: On-device neural network segmentation (@imgly/background-removal ISNet ONNX)
 *    cutting the exact original photo pixels into a genuine RGBA transparent PNG.
 * 2. Fallback: Server-side Gemini Vision non-generative polygon segmentation (/api/remove-bg-segment)
 *    masking exact original pixels if on-device WASM/ONNX fails.
 * 3. Never regenerates or alters freezer pixels, logos, handles, glass doors, or wheels.
 */
export async function removeUnitBackgroundAI(
  source: Blob | string,
  options?: {
    onProgress?: (progress: UnitPhotoProgress) => void;
    maxDim?: number;
    maxChars?: number;
  }
): Promise<UnitBgRemovalResult> {
  const startedAt = Date.now();
  const onProgress = options?.onProgress;

  onProgress?.({
    stage: 'prepare',
    percent: 10,
    message: 'Menyiapkan foto unit untuk AI Remove Background...',
  });

  const inputBlob = typeof source === 'string' ? await dataUrlToBlob(source) : source;
  const inputDataUrl = typeof source === 'string' ? source : await blobToDataUrl(source);

  let primaryError: Error | null = null;

  // Primary Engine: @imgly/background-removal (ISNet neural segmentation, pixel-exact transparent PNG)
  try {
    onProgress?.({
      stage: 'model',
      percent: 18,
      message: 'Memuat model AI Background Removal...',
    });

    const { removeBackground } = await import('@imgly/background-removal');

    const resultBlob = await removeBackground(inputBlob, {
      model: 'isnet_fp16',
      output: {
        format: 'image/png',
        quality: 0.92,
      },
      progress: (key: string, current: number, total: number) => {
        const ratio = total > 0 ? Math.min(1, current / total) : 0;
        if (key.includes('fetch')) {
          onProgress?.({
            stage: 'model',
            percent: Math.round(20 + ratio * 42),
            message: `Mengunduh model AI segmentasi (${Math.round(ratio * 100)}%)...`,
          });
        } else {
          onProgress?.({
            stage: 'segment',
            percent: Math.round(62 + ratio * 24),
            message: 'Mendeteksi objek freezer & menghapus background...',
          });
        }
      },
    });

    onProgress?.({
      stage: 'finalize',
      percent: 90,
      message: 'Merapikan tepi PNG transparan & mengoptimalkan ukuran...',
    });

    const optimized = await trimAndOptimizeTransparentPng(resultBlob, {
      maxDim: options?.maxDim ?? 680,
      maxChars: options?.maxChars ?? 255000,
    });

    onProgress?.({
      stage: 'finalize',
      percent: 100,
      message: 'Background berhasil dihapus (PNG Transparan)!',
    });

    return {
      transparentPngDataUrl: optimized.dataUrl,
      engine: 'imgly-isnet',
      width: optimized.width,
      height: optimized.height,
      transparentRatio: optimized.transparentRatio,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (err) {
    primaryError = err instanceof Error ? err : new Error(String(err));
    console.warn('Primary ISNet background removal failed, attempting server vision fallback:', primaryError.message);
  }

  // Fallback Engine: Server-side Gemini Vision Segmentation (/api/remove-bg-segment)
  try {
    const fallbackOut = await runServerVisionPolygonMask(inputDataUrl, onProgress);
    onProgress?.({
      stage: 'finalize',
      percent: 100,
      message: 'Background berhasil dihapus via AI Server (PNG Transparan)!',
    });
    return {
      transparentPngDataUrl: fallbackOut.dataUrl,
      engine: 'gemini-vision-segment',
      width: fallbackOut.width,
      height: fallbackOut.height,
      transparentRatio: fallbackOut.transparentRatio,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (fallbackErr) {
    const fallbackMsg = fallbackErr instanceof Error ? fallbackErr.message : '';
    const friendlyMsg =
      fallbackMsg && fallbackMsg.length > 8
        ? fallbackMsg
        : primaryError?.message || 'Layanan AI Remove Background sedang tidak tersedia atau sibuk.';
    throw new Error(
      `${friendlyMsg} Anda tetap dapat menggunakan Foto Original atau mencoba proses ulang.`
    );
  }
}
