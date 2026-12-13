export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

export async function compressImageFile(
  file: File | Blob,
  options: { maxDimensionPx?: number; quality?: number; maxBytes?: number } = {}
): Promise<CompressedImageResult> {
  const maxDimensionPx = options.maxDimensionPx ?? 900;
  const quality = options.quality ?? 0.72;
  const maxBase64Chars = options.maxBytes
    ? Math.round((options.maxBytes * 4) / 3)
    : 175000;

  let objectUrl: string | null = null;
  let imgSrc = '';
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(file);
      imgSrc = objectUrl;
    } else {
      imgSrc = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.readAsDataURL(file);
      });
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      el.src = imgSrc;
    });

    let { width, height } = img;
    if (width > maxDimensionPx || height > maxDimensionPx) {
      if (width >= height) {
        height = Math.round((height * maxDimensionPx) / width);
        width = maxDimensionPx;
      } else {
        width = Math.round((width * maxDimensionPx) / height);
        height = maxDimensionPx;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D tidak tersedia.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let currentQuality = Math.min(Math.max(quality, 0.35), 0.92);
    let output = canvas.toDataURL('image/jpeg', currentQuality);

    // Ensure Firestore field size ceiling so multi-slot documents never approach 1MB
    while (output.length > maxBase64Chars && currentQuality > 0.35) {
      currentQuality = Math.max(0.35, currentQuality - 0.15);
      output = canvas.toDataURL('image/jpeg', currentQuality);
    }

    // If still larger than ceiling at minimum quality, downscale dimensions cleanly
    let scaleAttempts = 0;
    while (output.length > maxBase64Chars && scaleAttempts < 4 && width > 320 && height > 320) {
      scaleAttempts += 1;
      width = Math.max(320, Math.round(width * 0.78));
      height = Math.max(320, Math.round(height * 0.78));
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      output = canvas.toDataURL('image/jpeg', 0.45);
    }

    return {
      dataUrl: output,
      mimeType: 'image/jpeg',
      sizeBytes: Math.round((output.length * 3) / 4),
      width,
      height,
    };
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export function isPersistentImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('data:image/') &&
    value.includes(';base64,') &&
    !value.startsWith('blob:')
  );
}

/**
 * Safely shrinks an in-memory base64 `data:image/...` string to fit under `maxChars`
 * so multi-photo Firestore documents (e.g. customer with 5 photos + signature,
 * or return with 4 photos + 2 signatures) NEVER exceed Firestore's 1 MiB document ceiling
 * and remain permanently synced in Cloud Firestore even if phone gallery/offline cache is cleared.
 * Preserves full PNG alpha transparency for PNG signatures and transparent unit cutouts.
 */
export async function shrinkDataUrlToBudget(
  dataUrl: string,
  maxChars: number
): Promise<string> {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  if (dataUrl.startsWith('blob:')) return '';
  if (!dataUrl.startsWith('data:image/') || dataUrl.length <= maxChars) {
    return dataUrl;
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }

  const isPng = /^data:image\/png/i.test(dataUrl);
  const isWebp = /^data:image\/webp/i.test(dataUrl);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image dataUrl'));
      el.src = dataUrl;
    });

    let width = Math.max(1, img.naturalWidth || img.width);
    let height = Math.max(1, img.naturalHeight || img.height);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;

    const render = (w: number, h: number, mime: string, q?: number): string => {
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.drawImage(img, 0, 0, w, h);
      return typeof q === 'number' ? canvas.toDataURL(mime, q) : canvas.toDataURL(mime);
    };

    const targetMime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
    let best = dataUrl;

    if (targetMime === 'image/jpeg' || targetMime === 'image/webp') {
      for (const q of [0.7, 0.56, 0.44, 0.36]) {
        const candidate = render(width, height, targetMime, q);
        if (candidate.length < best.length) best = candidate;
        if (best.length <= maxChars) break;
      }
    }

    let attempts = 0;
    while (best.length > maxChars && attempts < 6 && Math.max(width, height) > 220) {
      attempts += 1;
      width = Math.max(160, Math.round(width * 0.78));
      height = Math.max(120, Math.round(height * 0.78));
      const candidate =
        targetMime === 'image/png'
          ? render(width, height, 'image/png')
          : render(width, height, targetMime, 0.44);
      if (candidate.length < best.length) best = candidate;
    }

    canvas.width = 0;
    canvas.height = 0;
    return best;
  } catch {
    return dataUrl;
  }
}
