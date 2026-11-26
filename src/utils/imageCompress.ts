export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

export async function compressImageFile(
  file: File | Blob,
  options: { maxDimensionPx?: number; quality?: number } = {}
): Promise<CompressedImageResult> {
  const maxDimensionPx = options.maxDimensionPx ?? 900;
  const quality = options.quality ?? 0.72;

  const dataUrlRaw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File bukan gambar yang valid.'));
    el.src = dataUrlRaw;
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

  // Ensure Firestore field size ceiling (< 220KB base64) so multi-slot documents never approach 1MB
  while (output.length > 220000 && currentQuality > 0.32) {
    currentQuality -= 0.1;
    output = canvas.toDataURL('image/jpeg', currentQuality);
  }

  return {
    dataUrl: output,
    mimeType: 'image/jpeg',
    sizeBytes: Math.round((output.length * 3) / 4),
    width,
    height,
  };
}
