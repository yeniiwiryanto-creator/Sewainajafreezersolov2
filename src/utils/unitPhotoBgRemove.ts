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
  sizeBytes: number;
  mimeType: string;
}

export interface PreparedUnitPhoto {
  originalDataUrl: string;
  processingBlob: Blob;
  width: number;
  height: number;
  originalFileBytes: number;
  compressedBytes: number;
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

/**
 * Module-level state to work around two known @imgly/background-removal@1.7.0 behaviors:
 * 1. `init()` memoizes the FIRST `config` (including its `progress` callback), so subsequent units
 *    would otherwise never receive progress updates and appear frozen at 18%.
 *    Using a single stable dispatcher delegates live progress to whichever upload is currently active.
 * 2. ONNX WASM inference on mobile Chrome can exhaust heap memory after 3-4 consecutive photos.
 *    We serialize inferences, use lightweight `isnet_quint8`, enforce strict stall/total watchdogs,
 *    and automatically trip a session circuit-breaker to the fast server AI fallback if local WASM stalls.
 */
let activeImglyProgressListener: ((key: string, current: number, total: number) => void) | null = null;
let imglyModelWarmedUp = false;
let imglyCircuitBroken = false;
let imglyQueueTail: Promise<void> = Promise.resolve();

const stableImglyProgressBridge = (key: string, current: number, total: number): void => {
  activeImglyProgressListener?.(key, current, total);
};

export function resetLocalBgRemovalCircuit(): void {
  imglyCircuitBroken = false;
}

function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && (err.name === 'AbortError' || err.message === 'ABORTED')) return true;
  return false;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('ABORTED');
    err.name = 'AbortError';
    throw err;
  }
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
 * Automatically compresses an uploaded unit photo into two ultra-lightweight representations:
 * - originalDataUrl: auto-compressed backup (<= ~65 KB binary / 88K chars, WebP or JPEG)
 *   keeping RAM, IndexedDB, and Cloud Sync fast even with 100+ units.
 * - processingBlob: clean 640px compressed JPEG fed into AI segmentation for fast, low-RAM processing.
 */
export async function prepareOriginalUnitPhoto(
  file: File,
  options?: { maxBackupChars?: number; maxBackupDim?: number; maxAiDim?: number; quality?: number }
): Promise<PreparedUnitPhoto> {
  const validationErr = validateUnitPhotoFile(file);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const maxBackupChars = options?.maxBackupChars ?? 88000;
  const maxBackupDim = Math.min(720, Math.max(420, options?.maxBackupDim ?? 680));
  const maxAiDim = Math.min(680, Math.max(480, options?.maxAiDim ?? 640));
  const initialQuality = Math.min(0.8, Math.max(0.52, options?.quality ?? 0.72));

  const objectUrl = URL.createObjectURL(file);
  let aiCanvas: HTMLCanvasElement | null = null;
  let bakCanvas: HTMLCanvasElement | null = null;

  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = Math.max(1, img.naturalWidth || img.width);
    const naturalH = Math.max(1, img.naturalHeight || img.height);

    // 1. Lightweight, crisp JPEG processing blob for AI segmentation (fast & low RAM)
    const aiScale = Math.min(1, maxAiDim / Math.max(naturalW, naturalH));
    const aiW = Math.max(1, Math.round(naturalW * aiScale));
    const aiH = Math.max(1, Math.round(naturalH * aiScale));
    aiCanvas = document.createElement('canvas');
    aiCanvas.width = aiW;
    aiCanvas.height = aiH;
    const aiCtx = aiCanvas.getContext('2d');
    if (!aiCtx) throw new Error('Canvas browser tidak tersedia.');
    aiCtx.imageSmoothingEnabled = true;
    aiCtx.imageSmoothingQuality = 'high';
    aiCtx.drawImage(img, 0, 0, aiW, aiH);

    const processingBlob = await new Promise<Blob>((resolve, reject) => {
      aiCanvas!.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal menyiapkan gambar untuk AI.'))),
        'image/jpeg',
        0.82
      );
    });

    // Release AI canvas immediately before allocating backup canvas to minimize peak mobile RAM
    releaseCanvas(aiCanvas);
    aiCanvas = null;

    // 2. Auto-compressed original backup for card fallback, comparison & fast Cloud Sync
    const bakScale = Math.min(1, maxBackupDim / Math.max(naturalW, naturalH));
    let bakW = Math.max(1, Math.round(naturalW * bakScale));
    let bakH = Math.max(1, Math.round(naturalH * bakScale));
    bakCanvas = document.createElement('canvas');
    bakCanvas.width = bakW;
    bakCanvas.height = bakH;
    const bakCtx = bakCanvas.getContext('2d');
    if (!bakCtx) throw new Error('Canvas browser tidak tersedia.');
    bakCtx.imageSmoothingEnabled = true;
    bakCtx.imageSmoothingQuality = 'high';
    bakCtx.drawImage(img, 0, 0, bakW, bakH);

    const preferWebp = supportsWebpEncoding();
    const outMime = preferWebp ? 'image/webp' : 'image/jpeg';
    let quality = initialQuality;
    let originalDataUrl = bakCanvas.toDataURL(outMime, quality);
    let attempts = 0;

    while (originalDataUrl.length > maxBackupChars && attempts < 7) {
      if (quality > 0.46) {
        quality = Math.max(0.46, Number((quality - 0.08).toFixed(2)));
      } else {
        bakW = Math.max(300, Math.round(bakW * 0.82));
        bakH = Math.max(300, Math.round(bakH * 0.82));
        bakCanvas.width = bakW;
        bakCanvas.height = bakH;
        bakCtx.imageSmoothingEnabled = true;
        bakCtx.imageSmoothingQuality = 'high';
        bakCtx.drawImage(img, 0, 0, bakW, bakH);
      }
      originalDataUrl = bakCanvas.toDataURL(outMime, quality);
      attempts += 1;
    }

    return {
      originalDataUrl,
      processingBlob,
      width: bakW,
      height: bakH,
      originalFileBytes: file.size,
      compressedBytes: estimateDataUrlBytes(originalDataUrl),
    };
  } finally {
    releaseCanvas(aiCanvas);
    releaseCanvas(bakCanvas);
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Trims excess empty transparent borders cleanly (keeping a 4% breathing margin so lids, handles,
 * and wheels are NEVER cut), zeroes invisible RGB noise for higher compression, validates real alpha
 * transparency, and auto-compresses into an ultra-light transparent WebP (or compact PNG fallback)
 * targeting <= ~70 KB binary so cards, memory, and Firestore sync stay blazing fast.
 */
async function trimAndOptimizeTransparentPng(
  pngSource: Blob | string,
  options?: { maxDim?: number; maxChars?: number; quality?: number }
): Promise<{ dataUrl: string; width: number; height: number; transparentRatio: number; sizeBytes: number; mimeType: string }> {
  const maxDim = Math.min(540, Math.max(320, options?.maxDim ?? 500));
  const maxChars = options?.maxChars ?? 95000;
  const startWebpQuality = Math.min(0.84, Math.max(0.62, options?.quality ?? 0.78));

  const url = typeof pngSource === 'string' ? pngSource : URL.createObjectURL(pngSource);
  const shouldRevoke = typeof pngSource !== 'string';
  let workCanvas: HTMLCanvasElement | null = null;
  let outCanvas: HTMLCanvasElement | null = null;

  try {
    const img = await loadImageElement(url);
    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);

    workCanvas = document.createElement('canvas');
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
        const idx = (y * srcW + x) * 4;
        const a = px[idx + 3];
        if (a < 18) {
          transparentCount += 1;
          // Zero out hidden RGB values on fully transparent pixels for much better compression
          px[idx] = 0;
          px[idx + 1] = 0;
          px[idx + 2] = 0;
          px[idx + 3] = 0;
        } else {
          if (a >= 120) opaqueCount += 1;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    wCtx.putImageData(imgData, 0, 0);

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

    outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const oCtx = outCanvas.getContext('2d');
    if (!oCtx) throw new Error('Canvas output tidak tersedia.');
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.clearRect(0, 0, outW, outH);
    oCtx.drawImage(workCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    // Prefer alpha-preserving WebP (4x-6x lighter than PNG with full alpha transparency!)
    const useWebp = supportsWebpEncoding();
    let mimeType = useWebp ? 'image/webp' : 'image/png';
    let webpQuality = startWebpQuality;
    let dataUrl = useWebp
      ? outCanvas.toDataURL('image/webp', webpQuality)
      : outCanvas.toDataURL('image/png');

    if (useWebp && !dataUrl.startsWith('data:image/webp')) {
      mimeType = 'image/png';
      dataUrl = outCanvas.toDataURL('image/png');
    }

    let attempts = 0;
    const targetLimit = mimeType === 'image/webp' ? maxChars : Math.max(maxChars, 115000);
    while (dataUrl.length > targetLimit && attempts < 6) {
      if (mimeType === 'image/webp' && webpQuality > 0.52) {
        webpQuality = Math.max(0.52, Number((webpQuality - 0.08).toFixed(2)));
      } else {
        const ratio = Math.max(0.72, Math.sqrt((targetLimit * 0.88) / dataUrl.length));
        outW = Math.max(220, Math.round(outW * ratio));
        outH = Math.max(220, Math.round(outH * ratio));
        outCanvas.width = outW;
        outCanvas.height = outH;
        oCtx.imageSmoothingEnabled = true;
        oCtx.imageSmoothingQuality = 'high';
        oCtx.clearRect(0, 0, outW, outH);
        oCtx.drawImage(workCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
      }
      dataUrl =
        mimeType === 'image/webp'
          ? outCanvas.toDataURL('image/webp', webpQuality)
          : outCanvas.toDataURL('image/png');
      attempts += 1;
    }

    return {
      dataUrl,
      width: outW,
      height: outH,
      transparentRatio,
      sizeBytes: estimateDataUrlBytes(dataUrl),
      mimeType,
    };
  } finally {
    releaseCanvas(workCanvas);
    releaseCanvas(outCanvas);
    if (shouldRevoke) URL.revokeObjectURL(url);
  }
}

/**
 * Runs on-device @imgly/background-removal with:
 * - lightweight quantized `isnet_quint8` (~50% lower RAM than fp16 for Android Chrome)
 * - serialized queue (never overlaps two ONNX sessions in memory)
 * - live progress forwarding via stable module dispatcher (fixes @imgly memoize progress bug on units 2+)
 * - strict total + stall watchdogs + AbortSignal support so it can NEVER freeze at 18%
 */
async function runLocalImglyWithWatchdog(
  inputBlob: Blob,
  onProgress?: (p: UnitPhotoProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  throwIfAborted(signal);

  // Wait for any previous ONNX inference to settle before starting a new one
  const waitTurn = imglyQueueTail;
  let releaseTurn!: () => void;
  imglyQueueTail = new Promise<void>((resolve) => {
    releaseTurn = resolve;
  });

  try {
    await waitTurn;
    throwIfAborted(signal);

    onProgress?.({
      stage: 'model',
      percent: imglyModelWarmedUp ? 30 : 18,
      message: imglyModelWarmedUp
        ? 'Menjalankan AI segmentasi pada perangkat...'
        : 'Memuat model AI Background Removal (ringan)...',
    });

    const totalTimeoutMs = imglyModelWarmedUp ? 16000 : 28000;
    const stallTimeoutMs = imglyModelWarmedUp ? 12000 : 14000;

    return await new Promise<Blob>((resolve, reject) => {
      let settled = false;
      let lastPercent = imglyModelWarmedUp ? 30 : 18;
      let lastActivityAt = Date.now();

      const cleanup = () => {
        if (activeImglyProgressListener === handleProgress) {
          activeImglyProgressListener = null;
        }
        clearInterval(watchdogTimer);
        clearTimeout(totalTimer);
        signal?.removeEventListener('abort', handleAbort);
      };

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const succeed = (blob: Blob) => {
        if (settled) return;
        settled = true;
        imglyModelWarmedUp = true;
        cleanup();
        resolve(blob);
      };

      const handleAbort = () => {
        const err = new Error('ABORTED');
        err.name = 'AbortError';
        fail(err);
      };

      if (signal?.aborted) {
        handleAbort();
        return;
      }
      signal?.addEventListener('abort', handleAbort, { once: true });

      const handleProgress = (key: string, current: number, total: number) => {
        if (settled) return;
        lastActivityAt = Date.now();
        const ratio = total > 0 ? Math.min(1, current / total) : 0;
        if (key.includes('fetch')) {
          lastPercent = Math.max(lastPercent, Math.round(20 + ratio * 38));
          onProgress?.({
            stage: 'model',
            percent: lastPercent,
            message: `Mengunduh model AI segmentasi (${Math.round(ratio * 100)}%)...`,
          });
        } else {
          lastPercent = Math.max(lastPercent, Math.round(60 + ratio * 26));
          onProgress?.({
            stage: 'segment',
            percent: lastPercent,
            message: 'Mendeteksi objek freezer & menghapus background...',
          });
        }
      };

      activeImglyProgressListener = handleProgress;

      // Heartbeat + stall watchdog so UI never freezes silently at 18%
      const watchdogTimer = setInterval(() => {
        if (settled) return;
        const idleMs = Date.now() - lastActivityAt;
        if (idleMs >= stallTimeoutMs) {
          imglyCircuitBroken = true;
          fail(new Error('Model AI lokal terhenti di perangkat. Beralih ke AI Server...'));
          return;
        }
        // Gently advance visual feedback while ONNX inference is actively computing
        if (lastPercent < 78) {
          lastPercent = Math.min(78, lastPercent + 4);
          onProgress?.({
            stage: imglyModelWarmedUp ? 'segment' : 'model',
            percent: lastPercent,
            message: imglyModelWarmedUp
              ? 'Mendeteksi objek freezer & menghapus background...'
              : 'Memuat & menyiapkan model AI perangkat...',
          });
        }
      }, 2000);

      const totalTimer = setTimeout(() => {
        imglyCircuitBroken = true;
        fail(new Error('Waktu proses AI perangkat habis. Beralih ke AI Server...'));
      }, totalTimeoutMs);

      import('@imgly/background-removal')
        .then(({ removeBackground }) => {
          if (settled) return;
          lastActivityAt = Date.now();
          return removeBackground(inputBlob, {
            model: 'isnet_quint8',
            device: 'cpu',
            proxyToWorker: false,
            output: {
              format: 'image/png',
              quality: 0.9,
            },
            progress: stableImglyProgressBridge,
          });
        })
        .then((blob) => {
          if (!blob) return;
          succeed(blob);
        })
        .catch((err) => {
          const errorObj = err instanceof Error ? err : new Error(String(err));
          // Trip circuit breaker if WASM/ONNX ran out of memory or failed session init
          const lower = errorObj.message.toLowerCase();
          if (
            lower.includes('memory') ||
            lower.includes('wasm') ||
            lower.includes('session') ||
            lower.includes('fetch') ||
            lower.includes('oom') ||
            lower.includes('abort')
          ) {
            imglyCircuitBroken = true;
          }
          fail(errorObj);
        });
    });
  } finally {
    releaseTurn();
  }
}

/**
 * Server-side non-generative fallback using Gemini Vision object contour segmentation.
 * Strictly masks the EXACT original photograph pixels using the AI polygon (zero generative redrawing).
 */
async function runServerVisionPolygonMask(
  inputDataUrl: string,
  onProgress?: (p: UnitPhotoProgress) => void,
  signal?: AbortSignal,
  compressOptions?: { maxDim?: number; maxChars?: number; quality?: number }
): Promise<{
  dataUrl: string;
  width: number;
  height: number;
  transparentRatio: number;
  sizeBytes: number;
  mimeType: string;
}> {
  throwIfAborted(signal);

  onProgress?.({
    stage: 'fallback',
    percent: 48,
    message: 'Memproses segmentasi freezer via AI Server (cepat & hemat RAM)...',
  });

  const mimeMatch = inputDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  // Combine user abort signal with a strict 22s network timeout
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), 22000);
  const forwardAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });

  let res: Response;
  try {
    res = await fetch('/api/remove-bg-segment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: inputDataUrl, mimeType }),
      signal: timeoutController.signal,
    });
  } catch (err) {
    if (signal?.aborted) {
      const abortErr = new Error('ABORTED');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (isAbortError(err)) {
      throw new Error('Koneksi ke server AI segmentasi terlalu lama. Silakan coba lagi atau gunakan Foto Original.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', forwardAbort);
  }

  throwIfAborted(signal);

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
  const validPolygon = Array.isArray(seg.polygon)
    ? seg.polygon.filter(
        (pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))
      )
    : [];

  if (!seg.found || validPolygon.length < 4) {
    throw new Error('Objek freezer tidak terdeteksi oleh AI. Gunakan foto yang lebih jelas atau pilih Foto Original.');
  }

  onProgress?.({
    stage: 'finalize',
    percent: 84,
    message: 'Memisahkan background & mengompresi foto transparan...',
  });

  const img = await loadImageElement(inputDataUrl);
  throwIfAborted(signal);

  const w = Math.max(1, img.naturalWidth || img.width);
  const h = Math.max(1, img.naturalHeight || img.height);

  let maskCanvas: HTMLCanvasElement | null = null;
  let outCanvas: HTMLCanvasElement | null = null;

  try {
    // Build smooth anti-aliased alpha mask canvas from normalized 0..1000 AI polygon vertices
    maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mCtx = maskCanvas.getContext('2d');
    if (!mCtx) throw new Error('Canvas masker tidak tersedia.');

    mCtx.clearRect(0, 0, w, h);
    mCtx.beginPath();
    validPolygon.forEach((pt, idx) => {
      const px = Math.max(0, Math.min(w, ((Number(pt[0]) || 0) / 1000) * w));
      const py = Math.max(0, Math.min(h, ((Number(pt[1]) || 0) / 1000) * h));
      if (idx === 0) mCtx.moveTo(px, py);
      else mCtx.lineTo(px, py);
    });
    mCtx.closePath();
    mCtx.fillStyle = '#000000';
    try {
      mCtx.filter = 'blur(0.9px)';
    } catch {
      // Older mobile browsers may ignore canvas filter
    }
    mCtx.fill();

    // Apply mask directly to exact original photograph pixels (zero pixel regeneration)
    outCanvas = document.createElement('canvas');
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
    releaseCanvas(maskCanvas);
    releaseCanvas(outCanvas);
    maskCanvas = null;
    outCanvas = null;

    return await trimAndOptimizeTransparentPng(rawPng, compressOptions);
  } finally {
    releaseCanvas(maskCanvas);
    releaseCanvas(outCanvas);
  }
}

/**
 * Real Non-Generative AI Background Removal for commercial freezer / showcase photos.
 * 1. Primary: On-device neural network segmentation (@imgly/background-removal ISNet-quint8 ONNX)
 *    with strict watchdog & memory cleanup, cutting exact original photo pixels into an auto-compressed
 *    transparent WebP/PNG cutout.
 * 2. Automatic Fallback: Server-side Gemini Vision non-generative polygon segmentation (/api/remove-bg-segment)
 *    masking exact original pixels if on-device WASM/ONNX stalls, times out, or hits mobile RAM limits.
 * 3. Never regenerates or alters freezer pixels, logos, handles, glass doors, or wheels.
 */
export async function removeUnitBackgroundAI(
  source: Blob | string,
  options?: {
    onProgress?: (progress: UnitPhotoProgress) => void;
    maxDim?: number;
    maxChars?: number;
    quality?: number;
    signal?: AbortSignal;
    preferServerFallback?: boolean;
  }
): Promise<UnitBgRemovalResult> {
  const startedAt = Date.now();
  const onProgress = options?.onProgress;
  const signal = options?.signal;
  const compressOptions = {
    maxDim: options?.maxDim ?? 500,
    maxChars: options?.maxChars ?? 95000,
    quality: options?.quality ?? 0.78,
  };

  throwIfAborted(signal);

  onProgress?.({
    stage: 'prepare',
    percent: 10,
    message: 'Menyiapkan foto terkompresi untuk AI Remove Background...',
  });

  const inputBlob = typeof source === 'string' ? await dataUrlToBlob(source) : source;
  throwIfAborted(signal);
  const inputDataUrl = typeof source === 'string' ? source : await blobToDataUrl(source);
  throwIfAborted(signal);

  let primaryError: Error | null = null;
  const skipLocalImgly = Boolean(options?.preferServerFallback || imglyCircuitBroken);

  // Primary Engine: @imgly/background-removal (ISNet-quint8 neural segmentation)
  if (!skipLocalImgly) {
    try {
      const resultBlob = await runLocalImglyWithWatchdog(inputBlob, onProgress, signal);
      throwIfAborted(signal);

      onProgress?.({
        stage: 'finalize',
        percent: 90,
        message: 'Merapikan tepi transparan & mengompresi ukuran otomatis...',
      });

      const optimized = await trimAndOptimizeTransparentPng(resultBlob, compressOptions);
      throwIfAborted(signal);

      onProgress?.({
        stage: 'finalize',
        percent: 100,
        message: `Background dihapus & terkompresi (${formatFileSizeShort(optimized.sizeBytes)})!`,
      });

      return {
        transparentPngDataUrl: optimized.dataUrl,
        engine: 'imgly-isnet',
        width: optimized.width,
        height: optimized.height,
        transparentRatio: optimized.transparentRatio,
        elapsedMs: Date.now() - startedAt,
        sizeBytes: optimized.sizeBytes,
        mimeType: optimized.mimeType,
      };
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        throw err;
      }
      primaryError = err instanceof Error ? err : new Error(String(err));
      console.warn('Local ISNet background removal fell back to server AI:', primaryError.message);
    }
  }

  throwIfAborted(signal);

  // Fallback Engine: Server-side Gemini Vision Segmentation (/api/remove-bg-segment)
  try {
    const fallbackOut = await runServerVisionPolygonMask(
      inputDataUrl,
      onProgress,
      signal,
      compressOptions
    );
    throwIfAborted(signal);

    onProgress?.({
      stage: 'finalize',
      percent: 100,
      message: `Background dihapus & terkompresi via AI Server (${formatFileSizeShort(fallbackOut.sizeBytes)})!`,
    });

    return {
      transparentPngDataUrl: fallbackOut.dataUrl,
      engine: 'gemini-vision-segment',
      width: fallbackOut.width,
      height: fallbackOut.height,
      transparentRatio: fallbackOut.transparentRatio,
      elapsedMs: Date.now() - startedAt,
      sizeBytes: fallbackOut.sizeBytes,
      mimeType: fallbackOut.mimeType,
    };
  } catch (fallbackErr) {
    if (isAbortError(fallbackErr) || signal?.aborted) {
      throw fallbackErr;
    }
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
