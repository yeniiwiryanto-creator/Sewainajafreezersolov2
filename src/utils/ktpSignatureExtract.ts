/**
 * Non-generative AI Signature Extraction from Indonesian e-KTP.
 *
 * Flow:
 * 1. Sends a lightweight copy of the uploaded KTP photo to `/api/extract-ktp-signature`
 *    (Gemini Vision) to obtain the exact normalized bounding box [0..1000] of the
 *    card holder's handwritten ink signature.
 * 2. Crops the ORIGINAL KTP pixels (preserving authentic handwritten strokes — NEVER AI-redrawn).
 * 3. Runs local-background adaptive ink extraction tuned for Indonesian e-KTP blue/cyan
 *    holographic cards so card background becomes 100% transparent while dark ink strokes
 *    remain crisp, smooth, and auto-trimmed as a lightweight transparent PNG Data URL.
 */

export interface KtpSignatureBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface KtpSignatureExtractionResult {
  dataUrl: string;
  confidence: number;
  box: KtpSignatureBox;
  model?: string;
}

export interface CropInkExtractionResult {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  inkPixelCount: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure pixel-level adaptive ink extractor for cropped e-KTP signature regions.
 * Uses an integral-image local background luminance estimator so uneven lighting,
 * shadows, and blue/cyan Indonesian e-KTP backgrounds are cleanly stripped into
 * transparent alpha while preserving authentic handwritten ink strokes.
 */
export function extractInkStrokesFromCropRgba(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number
): CropInkExtractionResult {
  const count = width * height;
  const out = new Uint8ClampedArray(count * 4);
  if (width < 4 || height < 4) {
    return { pixels: out, width, height, inkPixelCount: 0, bounds: null };
  }

  // 1. Compute per-pixel luminance and cyan-blue dominance (e-KTP card background has strong blue/cyan)
  const luma = new Float32Array(count);
  const blueDom = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r = srcRgba[p];
    const g = srcRgba[p + 1];
    const b = srcRgba[p + 2];
    luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    // Positive when pixel is distinctly bluish/cyan like an Indonesian e-KTP background
    blueDom[i] = Math.max(0, Math.min(b, (g + b) * 0.55) - r);
  }

  // 2. Build 2D summed-area table (integral image) for fast O(1) local background estimation
  const stride = width + 1;
  const sat = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOff = y * width;
    const satRow = (y + 1) * stride;
    const prevSatRow = y * stride;
    for (let x = 0; x < width; x++) {
      rowSum += luma[rowOff + x];
      sat[satRow + x + 1] = sat[prevSatRow + x + 1] + rowSum;
    }
  }

  const radius = clamp(Math.round(Math.min(width, height) * 0.18), 8, 28);
  const darkness = new Float32Array(count);
  let maxDarkness = 0;

  // Compute global 75th-percentile luminance (card surface estimate)
  const sampleStep = Math.max(1, Math.floor(count / 2500));
  const lumaSamples: number[] = [];
  for (let i = 0; i < count; i += sampleStep) {
    lumaSamples.push(luma[i]);
  }
  lumaSamples.sort((a, b) => a - b);
  const globalBgLum =
    lumaSamples.length > 0
      ? lumaSamples[Math.min(lumaSamples.length - 1, Math.floor(lumaSamples.length * 0.78))]
      : 195;

  // 3. Score each pixel's ink contrast against BOTH local surrounding card surface and global card surface
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        sat[(y1 + 1) * stride + (x1 + 1)] -
        sat[y0 * stride + (x1 + 1)] -
        sat[(y1 + 1) * stride + x0] +
        sat[y0 * stride + x0];
      const localMean = sum / Math.max(1, area);

      const idx = y * width + x;
      const lum = luma[idx];
      const localContrast = Math.max(0, localMean - lum);
      const globalContrast = Math.max(0, globalBgLum - lum);

      // Penalize medium-bright blue/cyan card pattern while letting dark black/navy ink pass cleanly
      const cyanPenalty = lum > 115 ? blueDom[idx] * 0.45 : blueDom[idx] * 0.12;
      const score = Math.max(0, localContrast * 0.72 + globalContrast * 0.38 - cyanPenalty);
      darkness[idx] = score;
      if (score > maxDarkness) maxDarkness = score;
    }
  }

  if (maxDarkness < 14) {
    return { pixels: out, width, height, inkPixelCount: 0, bounds: null };
  }

  // 4. Adaptive thresholds tuned to isolate continuous dark ink while removing faint KTP watermark/hologram
  const lowThresh = Math.max(15, Math.min(34, maxDarkness * 0.28));
  const highThresh = Math.max(lowThresh + 14, Math.min(78, maxDarkness * 0.62));

  const alphaMap = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const score = darkness[i];
    if (score <= lowThresh) {
      alphaMap[i] = 0;
    } else if (score >= highThresh) {
      alphaMap[i] = 255;
    } else {
      const t = (score - lowThresh) / Math.max(1, highThresh - lowThresh);
      // Smoothstep curve for crisp anti-aliased edges
      const smooth = t * t * (3 - 2 * t);
      alphaMap[i] = Math.round(smooth * 255);
    }
  }

  // 5. Remove isolated 1-pixel dust speckles while preserving fine signature strokes
  let inkPixelCount = 0;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      let a = alphaMap[idx];
      if (a === 0) continue;

      if (a < 210) {
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            if (alphaMap[ny * width + nx] > 45) neighbors += 1;
          }
        }
        if (neighbors <= 1) {
          a = 0;
        }
      }

      if (a > 12) {
        const p = idx * 4;
        // Deep professional ink (#0A2540) matching SignaturePad & PDF contracts
        out[p] = 10;
        out[p + 1] = 37;
        out[p + 2] = 64;
        out[p + 3] = a;
        inkPixelCount += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  return {
    pixels: out,
    width,
    height,
    inkPixelCount,
    bounds: inkPixelCount > 0 ? { minX, minY, maxX, maxY } : null,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar KTP.'));
    img.src = src;
  });
}

function prepareApiImageCopy(img: HTMLImageElement): { base64: string; mimeType: string } {
  const maxDim = 800;
  const origW = Math.max(1, img.naturalWidth || img.width);
  const origH = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.min(1, maxDim / Math.max(origW, origH));
  const w = Math.max(1, Math.round(origW * scale));
  const h = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D tidak tersedia pada perangkat ini.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  canvas.width = 0;
  canvas.height = 0;
  return {
    base64: dataUrl.replace(/^data:image\/jpeg;base64,/i, ''),
    mimeType: 'image/jpeg',
  };
}

export async function extractSignatureFromKtpDataUrl(
  ktpDataUrl: string
): Promise<KtpSignatureExtractionResult> {
  if (!ktpDataUrl || !ktpDataUrl.startsWith('data:image/')) {
    throw new Error('Upload Foto KTP Depan terlebih dahulu sebelum mengekstrak tanda tangan.');
  }

  const img = await loadImage(ktpDataUrl);
  const { base64, mimeType } = prepareApiImageCopy(img);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 28_000);

  let apiPayload: {
    success?: boolean;
    model?: string;
    error?: string;
    data?: {
      found?: boolean;
      confidence?: number;
      box?: KtpSignatureBox;
    };
  };

  try {
    const resp = await fetch('/api/extract-ktp-signature', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: base64, mimeType }),
      signal: controller.signal,
    });
    apiPayload = (await resp.json().catch(() => ({}))) as typeof apiPayload;
    if (!resp.ok) {
      throw new Error(apiPayload.error || `Gagal mendeteksi tanda tangan KTP (${resp.status}).`);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Waktu deteksi tanda tangan KTP habis. Silakan coba lagi.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }

  const parsed = apiPayload.data;
  const box = parsed?.box;
  if (
    !parsed?.found ||
    !box ||
    typeof box.xmin !== 'number' ||
    typeof box.xmax !== 'number' ||
    typeof box.ymin !== 'number' ||
    typeof box.ymax !== 'number' ||
    box.xmax <= box.xmin ||
    box.ymax <= box.ymin
  ) {
    throw new Error(
      'Tanda tangan pada foto KTP tidak terdeteksi jelas. Pastikan foto KTP tajam dan tidak terpotong di bagian kanan bawah.'
    );
  }

  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  // Add subtle 6% padding around AI bounding box so handwritten tails & flourishes are never clipped
  const rawX0 = (clamp(box.xmin, 0, 1000) / 1000) * natW;
  const rawY0 = (clamp(box.ymin, 0, 1000) / 1000) * natH;
  const rawX1 = (clamp(box.xmax, 0, 1000) / 1000) * natW;
  const rawY1 = (clamp(box.ymax, 0, 1000) / 1000) * natH;

  const padX = Math.max(4, (rawX1 - rawX0) * 0.06);
  const padY = Math.max(4, (rawY1 - rawY0) * 0.08);

  const cropX = Math.max(0, Math.floor(rawX0 - padX));
  const cropY = Math.max(0, Math.floor(rawY0 - padY));
  const cropW = Math.max(12, Math.min(natW - cropX, Math.ceil(rawX1 - rawX0 + padX * 2)));
  const cropH = Math.max(12, Math.min(natH - cropY, Math.ceil(rawY1 - rawY0 + padY * 2)));

  // Normalize crop resolution to 280..520px width for crisp anti-aliased strokes
  const targetScale = cropW < 260 ? Math.min(2.5, 320 / cropW) : cropW > 560 ? 520 / cropW : 1;
  const workW = Math.max(16, Math.round(cropW * targetScale));
  const workH = Math.max(16, Math.round(cropH * targetScale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx) {
    throw new Error('Canvas 2D tidak tersedia.');
  }

  workCtx.imageSmoothingEnabled = true;
  workCtx.imageSmoothingQuality = 'high';
  workCtx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, workW, workH);

  const srcData = workCtx.getImageData(0, 0, workW, workH);
  const extracted = extractInkStrokesFromCropRgba(srcData.data, workW, workH);

  if (!extracted.bounds || extracted.inkPixelCount < 18) {
    workCanvas.width = 0;
    workCanvas.height = 0;
    throw new Error(
      'Goresan tanda tangan pada KTP terlalu samar untuk diekstrak. Silakan foto ulang KTP dengan cahaya lebih terang atau goreskan manual.'
    );
  }

  const cleanedImgData = workCtx.createImageData(workW, workH);
  cleanedImgData.data.set(extracted.pixels);
  workCtx.putImageData(cleanedImgData, 0, 0);

  // Auto-trim transparent margins and export clean transparent PNG sized for SignaturePad & PDF
  const { minX, minY, maxX, maxY } = extracted.bounds;
  const trimPad = 12;
  const trimW = maxX - minX + 1;
  const trimH = maxY - minY + 1;

  const maxOutW = 480;
  const maxOutH = 190;
  const fitScale = Math.min(1, (maxOutW - trimPad * 2) / trimW, (maxOutH - trimPad * 2) / trimH);
  const finalW = Math.max(32, Math.round(trimW * fitScale) + trimPad * 2);
  const finalH = Math.max(24, Math.round(trimH * fitScale) + trimPad * 2);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = finalW;
  outCanvas.height = finalH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    workCanvas.width = 0;
    workCanvas.height = 0;
    throw new Error('Canvas 2D tidak tersedia.');
  }

  outCtx.clearRect(0, 0, finalW, finalH);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(
    workCanvas,
    minX,
    minY,
    trimW,
    trimH,
    trimPad,
    trimPad,
    finalW - trimPad * 2,
    finalH - trimPad * 2
  );

  const transparentPng = outCanvas.toDataURL('image/png');

  workCanvas.width = 0;
  workCanvas.height = 0;
  outCanvas.width = 0;
  outCanvas.height = 0;

  return {
    dataUrl: transparentPng,
    confidence: Math.round(clamp(Number(parsed.confidence ?? 85), 0, 100)),
    box,
    model: apiPayload.model,
  };
}
