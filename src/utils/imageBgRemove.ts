export type BgRemoveMode = 'smart-edge' | 'white-all';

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

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses an uploaded image without removing background (for full-bleed wallpapers/banners)
 * while keeping the data URL safely below Firestore size limits.
 */
export async function compressPdfAssetDataUrl(
  dataUrl: string,
  options?: { maxWidth?: number; maxHeight?: number; maxChars?: number }
): Promise<string> {
  const maxW = options?.maxWidth ?? 900;
  const maxH = options?.maxHeight ?? 900;
  const maxChars = options?.maxChars ?? 140000;

  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxW / Math.max(1, img.width), maxH / Math.max(1, img.height));
  let width = Math.max(1, Math.round(img.width * scale));
  let height = Math.max(1, Math.round(img.height * scale));

  const isPng = dataUrl.startsWith('data:image/png');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (isPng) {
    let png = canvas.toDataURL('image/png');
    if (png.length <= maxChars) return png;
    // Gently downscale PNG to preserve transparency if larger than maxChars
    let attempts = 0;
    while (png.length > maxChars && attempts < 4) {
      const ratio = Math.max(0.55, Math.sqrt((maxChars * 0.85) / png.length));
      width = Math.max(80, Math.round(width * ratio));
      height = Math.max(40, Math.round(height * ratio));
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      png = canvas.toDataURL('image/png');
      attempts += 1;
    }
    return png;
  }

  let quality = 0.8;
  let out = canvas.toDataURL('image/jpeg', quality);
  while (out.length > maxChars && quality > 0.35) {
    quality -= 0.1;
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}

/**
 * Removes background from a PDF background/watermark or header graphic image.
 * - 'smart-edge': BFS edge flood-fill from all 4 borders based on dominant border color (preserves white interiors of logos).
 * - 'white-all': removes background/white pixels everywhere (including enclosed spaces inside text/rings).
 * Outputs a transparent PNG safely sized for Firestore storage.
 */
export async function removeImageBackgroundFromDataUrl(
  dataUrl: string,
  options?: {
    mode?: BgRemoveMode;
    tolerance?: number; // 15..85, default 38
    maxWidth?: number;
    maxHeight?: number;
    maxChars?: number;
  }
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;

  const mode: BgRemoveMode = options?.mode ?? 'smart-edge';
  const tolerance = Math.min(90, Math.max(12, options?.tolerance ?? 38));
  const maxW = options?.maxWidth ?? 760;
  const maxH = options?.maxHeight ?? 760;
  const maxChars = options?.maxChars ?? 145000;

  const img = await loadImage(dataUrl);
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

  // Estimate dominant border background RGB from perimeter samples
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const stepX = Math.max(1, Math.floor(width / 48));
  const stepY = Math.max(1, Math.floor(height / 48));

  const sampleBorder = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (pixels[idx + 3] < 20) return;
    rs.push(pixels[idx]);
    gs.push(pixels[idx + 1]);
    bs.push(pixels[idx + 2]);
  };

  for (let x = 0; x < width; x += stepX) {
    sampleBorder(x, 0);
    sampleBorder(x, height - 1);
  }
  for (let y = 0; y < height; y += stepY) {
    sampleBorder(0, y);
    sampleBorder(width - 1, y);
  }

  const bgR = rs.length > 0 ? median(rs) : 255;
  const bgG = gs.length > 0 ? median(gs) : 255;
  const bgB = bs.length > 0 ? median(bs) : 255;

  const colorDist = (idx: number) => {
    const dr = pixels[idx] - bgR;
    const dg = pixels[idx + 1] - bgG;
    const db = pixels[idx + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  const hardThreshold = tolerance * 1.15;
  const featherThreshold = tolerance * 1.95;

  if (mode === 'white-all') {
    // Remove all pixels close to the detected background color (or bright white paper) anywhere in the image
    for (let i = 0; i < width * height; i++) {
      const idx = i * 4;
      const a = pixels[idx + 3];
      if (a < 10) {
        pixels[idx + 3] = 0;
        continue;
      }
      const dist = colorDist(idx);
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);

      if (dist <= hardThreshold || (lum >= 246 && sat < 18)) {
        pixels[idx + 3] = 0;
      } else if (dist < featherThreshold) {
        const t = (dist - hardThreshold) / Math.max(1, featherThreshold - hardThreshold);
        pixels[idx + 3] = Math.round(a * Math.max(0, Math.min(1, t)));
      }
    }
  } else {
    // Smart edge BFS flood-fill starting from all 4 image edges (preserves interior highlights/white shapes)
    const total = width * height;
    const visited = new Uint8Array(total);
    const removed = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const tryEnqueue = (x: number, y: number) => {
      const p = y * width + x;
      if (visited[p]) return;
      const idx = p * 4;
      if (pixels[idx + 3] < 20 || colorDist(idx) <= hardThreshold) {
        visited[p] = 1;
        removed[p] = 1;
        queue[tail++] = p;
      }
    };

    for (let x = 0; x < width; x++) {
      tryEnqueue(x, 0);
      tryEnqueue(x, height - 1);
    }
    for (let y = 0; y < height; y++) {
      tryEnqueue(0, y);
      tryEnqueue(width - 1, y);
    }

    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      const y = (p - x) / width;

      if (x > 0) tryEnqueue(x - 1, y);
      if (x + 1 < width) tryEnqueue(x + 1, y);
      if (y > 0) tryEnqueue(x, y - 1);
      if (y + 1 < height) tryEnqueue(x, y + 1);
    }

    // Apply transparency to removed pixels and soft-feather direct neighbors for crisp edges
    for (let p = 0; p < total; p++) {
      const idx = p * 4;
      if (removed[p]) {
        pixels[idx + 3] = 0;
        continue;
      }

      const x = p % width;
      const y = (p - x) / width;
      const touchesRemoved =
        (x > 0 && removed[p - 1]) ||
        (x + 1 < width && removed[p + 1]) ||
        (y > 0 && removed[p - width]) ||
        (y + 1 < height && removed[p + width]);

      if (touchesRemoved) {
        const dist = colorDist(idx);
        if (dist < featherThreshold) {
          const t = (dist - hardThreshold) / Math.max(1, featherThreshold - hardThreshold);
          pixels[idx + 3] = Math.round(pixels[idx + 3] * Math.max(0.12, Math.min(1, t)));
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  let result = canvas.toDataURL('image/png');
  // Downscale gently if transparent PNG exceeds Firestore-safe target
  let curW = width;
  let curH = height;
  let attempts = 0;
  while (result.length > maxChars && attempts < 4) {
    const ratio = Math.max(0.6, Math.sqrt((maxChars * 0.85) / result.length));
    curW = Math.max(80, Math.round(curW * ratio));
    curH = Math.max(40, Math.round(curH * ratio));
    const small = document.createElement('canvas');
    small.width = curW;
    small.height = curH;
    const sctx = small.getContext('2d');
    if (!sctx) break;
    sctx.clearRect(0, 0, curW, curH);
    sctx.drawImage(canvas, 0, 0, curW, curH);
    result = small.toDataURL('image/png');
    attempts += 1;
  }

  return result;
}
