import type { CompanySettings, Customer, FreezerReturn, TransactionSignature } from '../types';

const cleanedCache = new Map<string, string>();

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Automatically removes white / light-paper backgrounds from a signature image
 * and returns a crisp, auto-cropped transparent PNG data URL (<180KB for Firestore).
 */
export async function removeSignatureBackgroundFromDataUrl(
  dataUrl: string,
  options?: { force?: boolean; maxWidth?: number; maxHeight?: number }
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;

  const force = options?.force ?? false;
  const cacheKey = `${force ? 'F:' : 'A:'}${dataUrl.length}:${dataUrl.slice(0, 64)}:${dataUrl.slice(-32)}`;
  const cached = cleanedCache.get(cacheKey);
  if (cached) return cached;

  try {
    const img = await loadImage(dataUrl);
    const maxW = options?.maxWidth ?? 640;
    const maxH = options?.maxHeight ?? 260;

    const scale = Math.min(1, maxW / Math.max(1, img.width), maxH / Math.max(1, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return dataUrl;

    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const pixels = imageData.data;

    // Sample border pixels to detect whether the image is already transparent or has a paper background
    let borderCount = 0;
    let transparentBorderCount = 0;
    const bgRs: number[] = [];
    const bgGs: number[] = [];
    const bgBs: number[] = [];

    const samplePixel = (x: number, y: number) => {
      const idx = (y * width + x) * 4;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const a = pixels[idx + 3];
      borderCount += 1;
      if (a < 25) {
        transparentBorderCount += 1;
      } else {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 140) {
          bgRs.push(r);
          bgGs.push(g);
          bgBs.push(b);
        }
      }
    };

    const stepX = Math.max(1, Math.floor(width / 40));
    const stepY = Math.max(1, Math.floor(height / 24));
    for (let x = 0; x < width; x += stepX) {
      samplePixel(x, 0);
      samplePixel(x, height - 1);
    }
    for (let y = 0; y < height; y += stepY) {
      samplePixel(0, y);
      samplePixel(width - 1, y);
    }

    // Already transparent PNG -> return untouched when not forced
    if (!force && borderCount > 0 && transparentBorderCount / borderCount >= 0.7) {
      cleanedCache.set(cacheKey, dataUrl);
      return dataUrl;
    }

    // Estimate paper background color from bright border pixels (default pure white)
    const bgR = bgRs.length >= 6 ? median(bgRs) : 255;
    const bgG = bgGs.length >= 6 ? median(bgGs) : 255;
    const bgB = bgBs.length >= 6 ? median(bgBs) : 255;
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    // Thresholds tuned for both crisp digital white backgrounds and smartphone photos of white/cream paper
    const clearLumThreshold = Math.max(178, bgLum - 26);
    const solidInkLumThreshold = Math.max(95, clearLumThreshold - 68);

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let foundInk = false;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const r = pixels[idx];
        const g = pixels[idx + 1];
        const b = pixels[idx + 2];
        const a = pixels[idx + 3];

        if (a < 12) {
          pixels[idx + 3] = 0;
          continue;
        }

        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxCh = Math.max(r, g, b);
        const minCh = Math.min(r, g, b);
        const sat = maxCh - minCh;
        const distFromBg = Math.sqrt(
          (r - bgR) * (r - bgR) + (g - bgG) * (g - bgG) + (b - bgB) * (b - bgB)
        );

        // Pure paper background or very bright neutral halo -> fully transparent
        const isPaper =
          lum >= 242 ||
          (lum >= clearLumThreshold && sat < 34) ||
          (distFromBg < 34 && lum >= 165 && sat < 28);

        if (isPaper) {
          pixels[idx + 3] = 0;
          continue;
        }

        // Preserve colored pen ink (blue/navy/black) even if medium brightness
        let nextAlpha = a;
        if (sat < 42 && lum > solidInkLumThreshold) {
          // Smooth anti-aliased edge ramp between paper and ink
          const t = (clearLumThreshold - lum) / Math.max(1, clearLumThreshold - solidInkLumThreshold);
          const clamped = Math.max(0, Math.min(1, t));
          nextAlpha = Math.round(a * clamped);
          // Slightly darken edge pixels to eliminate white halo artifacts on colored PDF backgrounds
          pixels[idx] = Math.max(0, Math.round(r * (0.72 + 0.28 * clamped)));
          pixels[idx + 1] = Math.max(0, Math.round(g * (0.72 + 0.28 * clamped)));
          pixels[idx + 2] = Math.max(0, Math.round(b * (0.72 + 0.28 * clamped)));
        }

        pixels[idx + 3] = nextAlpha;

        if (nextAlpha > 20) {
          foundInk = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);

    let outCanvas = canvas;
    if (foundInk && maxX > minX && maxY > minY) {
      const pad = 10;
      const sx = Math.max(0, minX - pad);
      const sy = Math.max(0, minY - pad);
      const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
      const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

      const cropped = document.createElement('canvas');
      cropped.width = sw;
      cropped.height = sh;
      const cctx = cropped.getContext('2d');
      if (cctx) {
        cctx.clearRect(0, 0, sw, sh);
        cctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
        outCanvas = cropped;
      }
    }

    // Export strictly as transparent PNG (resize slightly if needed to keep under Firestore 200KB limit)
    let result = outCanvas.toDataURL('image/png');
    if (result.length > 180000) {
      const ratio = Math.sqrt(160000 / result.length);
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round(outCanvas.width * ratio));
      small.height = Math.max(1, Math.round(outCanvas.height * ratio));
      const sctx = small.getContext('2d');
      if (sctx) {
        sctx.clearRect(0, 0, small.width, small.height);
        sctx.drawImage(outCanvas, 0, 0, small.width, small.height);
        result = small.toDataURL('image/png');
      }
    }

    cleanedCache.set(cacheKey, result);
    return result;
  } catch {
    return dataUrl;
  }
}

/**
 * Cleans an uploaded File (from phone gallery) into a transparent PNG signature data URL.
 */
export async function removeSignatureBackgroundFromFile(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file tanda tangan.'));
    reader.readAsDataURL(file);
  });
  return removeSignatureBackgroundFromDataUrl(rawDataUrl, { force: true });
}

/**
 * Ensures all signatures embedded in Invoice/Contract PDFs have transparent backgrounds,
 * even for legacy signatures previously saved with white canvas fills.
 */
export async function prepareTransparentPdfSignatures(params: {
  signature?: TransactionSignature;
  customer?: Customer;
  settings: CompanySettings;
}): Promise<{ signature?: TransactionSignature; settings: CompanySettings }> {
  const { signature, customer, settings } = params;
  const rawCustSig = signature?.customerSignature || customer?.customerSignature || '';

  const [cleanOwnerSig, cleanSettingsOffSig, cleanCustSig, cleanOffSig, cleanOwnerSnap] =
    await Promise.all([
      settings.ownerSignature
        ? removeSignatureBackgroundFromDataUrl(settings.ownerSignature)
        : Promise.resolve(settings.ownerSignature),
      settings.officerSignature
        ? removeSignatureBackgroundFromDataUrl(settings.officerSignature)
        : Promise.resolve(settings.officerSignature),
      rawCustSig
        ? removeSignatureBackgroundFromDataUrl(rawCustSig)
        : Promise.resolve(rawCustSig),
      signature?.officerSignature
        ? removeSignatureBackgroundFromDataUrl(signature.officerSignature)
        : Promise.resolve(signature?.officerSignature || ''),
      signature?.ownerSignatureSnapshot
        ? removeSignatureBackgroundFromDataUrl(signature.ownerSignatureSnapshot)
        : Promise.resolve(signature?.ownerSignatureSnapshot || ''),
    ]);

  const nextSettings: CompanySettings =
    cleanOwnerSig !== settings.ownerSignature || cleanSettingsOffSig !== settings.officerSignature
      ? {
          ...settings,
          ownerSignature: cleanOwnerSig,
          officerSignature: cleanSettingsOffSig,
        }
      : settings;

  const nextSignature: TransactionSignature | undefined = signature
    ? {
        ...signature,
        customerSignature: cleanCustSig,
        officerSignature: cleanOffSig,
        ownerSignatureSnapshot: cleanOwnerSnap,
      }
    : cleanCustSig
      ? {
          id: `sig_cust_${customer?.id || 'tmp'}`,
          userId: settings.userId,
          transactionId: '',
          customerSignature: cleanCustSig,
          officerSignature: cleanSettingsOffSig || '',
          ownerSignatureSnapshot: cleanOwnerSig || '',
          customerName: customer?.nama || '',
          officerName: settings.officerName || '',
          ownerName: settings.ownerName || '',
          signedAt: new Date().toISOString(),
        }
      : undefined;

  return { signature: nextSignature, settings: nextSettings };
}

export async function prepareTransparentReturnSignatures(
  ret: FreezerReturn,
  fallbackOfficerSignature?: string
): Promise<FreezerReturn> {
  const effectiveOfficerSig = ret.officerSignature || fallbackOfficerSignature || '';
  const [cleanCust, cleanOff] = await Promise.all([
    ret.customerSignature
      ? removeSignatureBackgroundFromDataUrl(ret.customerSignature)
      : Promise.resolve(ret.customerSignature),
    effectiveOfficerSig
      ? removeSignatureBackgroundFromDataUrl(effectiveOfficerSig)
      : Promise.resolve(effectiveOfficerSig),
  ]);

  return {
    ...ret,
    customerSignature: cleanCust,
    officerSignature: cleanOff,
  };
}
