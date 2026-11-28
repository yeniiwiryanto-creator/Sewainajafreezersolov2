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
    : 220000;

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
