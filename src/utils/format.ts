export function generateId(prefix = 'doc'): string {
  const rand = Math.random().toString(36).substring(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function formatRupiah(amount: number | undefined | null): string {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatNumber(amount: number | undefined | null): string {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return new Intl.NumberFormat('id-ID').format(num);
}

export function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  if (!isoDate) return todayIsoDate();
  const base = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return todayIsoDate();
  base.setDate(base.getDate() + Number(days || 0));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const day = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateId(isoOrDmy: string | undefined | null): string {
  if (!isoOrDmy) return '-';
  if (/^\d{2}-\d{2}-\d{4}$/.test(isoOrDmy)) return isoOrDmy;
  const d = new Date(isoOrDmy.length === 10 ? `${isoOrDmy}T00:00:00` : isoOrDmy);
  if (Number.isNaN(d.getTime())) return isoOrDmy;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function diffDaysFromToday(isoDate: string): number {
  if (!isoDate) return 0;
  const target = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  const now = new Date(`${todayIsoDate()}T00:00:00`);
  if (Number.isNaN(target.getTime())) return 0;
  return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function normalizeIndonesianPhone(raw: string): string {
  const digits = (raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+62')) return `0${digits.slice(3)}`;
  if (digits.startsWith('62') && digits.length >= 10) return `0${digits.slice(2)}`;
  if (digits.startsWith('8') && digits.length >= 9) return `0${digits}`;
  return digits.replace(/\+/g, '');
}

export function toWhatsAppNumber(raw: string): string {
  const normalized = normalizeIndonesianPhone(raw);
  if (!normalized) return '';
  if (normalized.startsWith('0')) return `62${normalized.slice(1)}`;
  return normalized;
}

export function validateNik16(nik: string): { valid: boolean; message: string } {
  const clean = (nik || '').replace(/\s+/g, '');
  if (!clean) return { valid: false, message: 'NIK wajib diisi (16 digit).' };
  if (!/^\d{16}$/.test(clean)) {
    return { valid: false, message: `NIK harus tepat 16 digit angka (saat ini ${clean.length} karakter).` };
  }
  return { valid: true, message: 'NIK valid (16 digit).' };
}

export function validateTanggalLahirDmy(dob: string): { valid: boolean; message: string } {
  if (!dob) return { valid: true, message: '' };
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(dob.trim());
  if (!match) return { valid: false, message: 'Format tanggal lahir harus DD-MM-YYYY (contoh: 17-08-1990).' };
  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1900 || yyyy > new Date().getFullYear()) {
    return { valid: false, message: 'Tanggal lahir tidak valid.' };
  }
  return { valid: true, message: 'Tanggal lahir valid.' };
}

export function generateUnitCode(existingCodes: string[]): string {
  let maxNum = 0;
  const used = new Set(existingCodes.map((c) => (c || '').trim().toUpperCase()));
  for (const code of existingCodes) {
    const m = /(?:FRZ-SOC-|SAF-|UNIT-)(\d+)/i.exec(code || '') || /(\d+)$/.exec(code || '');
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  let next = maxNum + 1;
  let candidate = `FRZ-SOC-${String(next).padStart(4, '0')}`;
  while (used.has(candidate.toUpperCase())) {
    next += 1;
    candidate = `FRZ-SOC-${String(next).padStart(4, '0')}`;
  }
  return candidate;
}

export function generateCustomerCode(existingCodes: string[]): string {
  let maxNum = 0;
  for (const code of existingCodes) {
    const m = /CUST\/SAF\/(\d+)/i.exec(code || '');
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `CUST/SAF/${String(maxNum + 1).padStart(4, '0')}`;
}

export function generateInvoiceCode(existingInvoices: string[]): string {
  const year = new Date().getFullYear();
  let maxNum = 0;
  const regex = new RegExp(`INV\\/SAF\\/${year}\\/(\\d+)`, 'i');
  for (const inv of existingInvoices) {
    const m = regex.exec(inv || '');
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `INV/SAF/${year}/${String(maxNum + 1).padStart(4, '0')}`;
}

export function generateReturnCode(existingDocs: string[]): string {
  const year = new Date().getFullYear();
  let maxNum = 0;
  const regex = new RegExp(`RET\\/SAF\\/${year}\\/(\\d+)`, 'i');
  for (const doc of existingDocs) {
    const m = regex.exec(doc || '');
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `RET/SAF/${year}/${String(maxNum + 1).padStart(4, '0')}`;
}

export function buildGoogleMapsUrl(lat?: number | null, lng?: number | null): string {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return '';
  }
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${latStr}&mlon=${lngStr}#map=17/${latStr}/${lngStr}`;
}

export function buildWhatsAppLink(phone: string, text: string): string {
  const wa = toWhatsAppNumber(phone);
  const encoded = encodeURIComponent(text);
  return wa ? `https://wa.me/${wa}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export async function sha256Hex(content: string | Uint8Array): Promise<string> {
  const bytes =
    typeof content === 'string'
      ? new TextEncoder().encode(content)
      : new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sendBrowserNotification(title: string, body: string): Promise<{ ok: boolean; reason?: string }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, reason: 'Browser ini tidak mendukung Web Notification API.' };
  }
  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return { ok: false, reason: 'Izin notifikasi ditolak oleh browser.' };
  }
  try {
    new Notification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
    });
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Notifikasi diblokir pada konteks iframe/browser ini.' };
  }
}

export function toUpperText(value?: string | null): string {
  return (value || '').trim().toUpperCase();
}

