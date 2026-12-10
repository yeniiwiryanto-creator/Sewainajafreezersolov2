import type {
  CompanySettings,
  FreezerUnit,
  Quotation,
  QuotationStatus,
  QuotationUnitItem,
} from '../types';
import { formatDateId, formatRupiah, todayIsoDate } from './format';

export const DEFAULT_QUOTATION_TERMS = {
  ketentuanPembayaran:
    'Pembayaran dilakukan maksimal pada saat pengiriman unit (atau DP minimal 50% saat pemesanan dan pelunasan saat serah terima unit) melalui transfer rekening resmi SEWAin Aja Freezer atau QRIS.',
  ketentuanPengiriman:
    'Pengiriman dan penjemputan unit dijadwalkan setelah konfirmasi persetujuan penawaran. Biaya kirim menyesuaikan jarak lokasi pemasangan di wilayah Solo Raya dan sekitarnya.',
  ketentuanPenggunaan:
    'Unit freezer hanya digunakan sesuai kapasitas dan peruntukan penyimpanan produk beku pada lokasi yang terdaftar. Penyewa dilarang memindahtangankan atau memodifikasi unit tanpa izin tertulis.',
  ketentuanPerawatan:
    'Penyewa wajib menjaga kebersihan, kestabilan listrik, dan sirkulasi udara di sekitar mesin freezer. Kendala teknis normal selama masa sewa ditangani oleh teknisi SEWAin Aja Freezer.',
  ketentuanMasaBerlaku:
    'Penawaran harga ini berlaku sesuai tanggal masa berlaku yang tertera. Ketersediaan unit mengikuti jadwal stok saat konfirmasi pemesanan (PO/Persetujuan) diterima.',
  ketentuanLain:
    'Harga belum termasuk biaya bongkar muat khusus (lantai atas tanpa lift) apabila diperlukan. Perubahan jumlah unit atau durasi sewa dapat disesuaikan kembali sesuai kesepakatan kedua belah pihak.',
};

/**
 * Generates an RFC4122-compliant UUID (matches ^[a-zA-Z0-9_-]+$ Firestore doc ID rules).
 */
export function generateQuotationUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Generates an automatic, guaranteed-unique Quotation number: QTN/SAF/YYYY/0001
 */
export function generateQuotationNumber(existingNumbers: string[]): string {
  const year = new Date().getFullYear();
  const used = new Set(existingNumbers.map((n) => (n || '').trim().toUpperCase()));
  let maxNum = 0;
  const regex = new RegExp(`QTN\\/SAF\\/${year}\\/(\\d+)`, 'i');
  for (const num of existingNumbers) {
    const m = regex.exec(num || '');
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  let next = maxNum + 1;
  let candidate = `QTN/SAF/${year}/${String(next).padStart(4, '0')}`;
  while (used.has(candidate.toUpperCase())) {
    next += 1;
    candidate = `QTN/SAF/${year}/${String(next).padStart(4, '0')}`;
  }
  return candidate;
}

export function safeNonNegativeInt(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

/**
 * Calculates subtotal for a single quotation unit item.
 * Respects manualSubtotalOverride if the user explicitly edited the subtotal.
 */
export function calculateQuotationItemSubtotal(item: {
  jumlahUnit: number;
  hargaSewaPerUnit: number;
  diskonItem: number;
  subtotal?: number;
  manualSubtotalOverride?: boolean;
}): number {
  if (item.manualSubtotalOverride && typeof item.subtotal === 'number' && Number.isFinite(item.subtotal)) {
    return Math.max(0, Math.round(item.subtotal));
  }
  const qty = Math.max(1, safeNonNegativeInt(item.jumlahUnit) || 1);
  const unitPrice = safeNonNegativeInt(item.hargaSewaPerUnit);
  const disc = safeNonNegativeInt(item.diskonItem);
  return Math.max(0, qty * unitPrice - disc);
}

export interface QuotationTotalsBreakdown {
  totalUnitCount: number;
  subtotalBruto: number;
  totalDiskonItem: number;
  subtotalUnit: number;
  biayaPengiriman: number;
  biayaInstalasi: number;
  biayaTambahanLain: number;
  totalBiayaTambahan: number;
  diskonKeseluruhan: number;
  totalDiskon: number;
  autoGrandTotal: number;
  grandTotal: number;
}

export function calculateQuotationTotals(params: {
  items: QuotationUnitItem[];
  biayaPengiriman: number;
  biayaInstalasi: number;
  biayaTambahanLain: number;
  diskonKeseluruhan: number;
  manualGrandTotalOverride?: boolean;
  manualGrandTotalValue?: number;
}): QuotationTotalsBreakdown {
  let totalUnitCount = 0;
  let subtotalBruto = 0;
  let totalDiskonItem = 0;
  let subtotalUnit = 0;

  for (const item of params.items) {
    const qty = Math.max(1, safeNonNegativeInt(item.jumlahUnit) || 1);
    const price = safeNonNegativeInt(item.hargaSewaPerUnit);
    const disc = safeNonNegativeInt(item.diskonItem);
    const sub = calculateQuotationItemSubtotal(item);

    totalUnitCount += qty;
    subtotalBruto += qty * price;
    totalDiskonItem += disc;
    subtotalUnit += sub;
  }

  const biayaPengiriman = safeNonNegativeInt(params.biayaPengiriman);
  const biayaInstalasi = safeNonNegativeInt(params.biayaInstalasi);
  const biayaTambahanLain = safeNonNegativeInt(params.biayaTambahanLain);
  const totalBiayaTambahan = biayaPengiriman + biayaInstalasi + biayaTambahanLain;
  const diskonKeseluruhan = safeNonNegativeInt(params.diskonKeseluruhan);
  const totalDiskon = totalDiskonItem + diskonKeseluruhan;
  const autoGrandTotal = Math.max(0, subtotalUnit + totalBiayaTambahan - diskonKeseluruhan);
  const grandTotal =
    params.manualGrandTotalOverride &&
    typeof params.manualGrandTotalValue === 'number' &&
    Number.isFinite(params.manualGrandTotalValue)
      ? Math.max(0, Math.round(params.manualGrandTotalValue))
      : autoGrandTotal;

  return {
    totalUnitCount,
    subtotalBruto,
    totalDiskonItem,
    subtotalUnit,
    biayaPengiriman,
    biayaInstalasi,
    biayaTambahanLain,
    totalBiayaTambahan,
    diskonKeseluruhan,
    totalDiskon,
    autoGrandTotal,
    grandTotal,
  };
}

/**
 * Resolves the best matching rental rate from a master FreezerUnit's priceList for a given duration.
 */
export function resolveMasterUnitPriceForDuration(
  unit: FreezerUnit | undefined,
  durasiHari: number
): number {
  if (!unit || !Array.isArray(unit.priceList) || unit.priceList.length === 0) return 0;
  const regularTiers = unit.priceList.filter((p) => p.programSewa === 'Sewa Reguler');
  const pool = regularTiers.length > 0 ? regularTiers : unit.priceList;

  const exact = pool.find((p) => Number(p.durasiHari) === Number(durasiHari));
  if (exact && Number.isFinite(Number(exact.harga))) {
    return safeNonNegativeInt(exact.harga);
  }

  // Scale proportionally from 30-day tier if 60/90 days requested and exact tier is absent
  const monthlyTier = pool.find((p) => Number(p.durasiHari) === 30);
  if (monthlyTier && Number(durasiHari) > 0 && Number(durasiHari) % 30 === 0) {
    return safeNonNegativeInt(monthlyTier.harga) * (Number(durasiHari) / 30);
  }

  // Nearest duration fallback
  const sorted = [...pool].sort(
    (a, b) => Math.abs(Number(a.durasiHari) - durasiHari) - Math.abs(Number(b.durasiHari) - durasiHari)
  );
  return safeNonNegativeInt(sorted[0]?.harga);
}

/**
 * Checks whether a quotation has passed its validity date while still pending.
 */
export function isQuotationPastValidDate(q: Quotation): boolean {
  if (!q.berlakuHingga) return false;
  if (q.status === 'DISETUJUI' || q.status === 'DITOLAK') return false;
  return q.berlakuHingga.slice(0, 10) < todayIsoDate();
}

export function getQuotationStatusMeta(status: QuotationStatus): {
  label: string;
  badgeClass: string;
  dotColor: string;
} {
  switch (status) {
    case 'DISETUJUI':
      return {
        label: 'DISETUJUI',
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35',
        dotColor: '#34D399',
      };
    case 'TERKIRIM':
      return {
        label: 'TERKIRIM',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
        dotColor: '#38BDF8',
      };
    case 'DITOLAK':
      return {
        label: 'DITOLAK',
        badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
        dotColor: '#FB7185',
      };
    case 'KADALUWARSA':
      return {
        label: 'KADALUWARSA',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
        dotColor: '#FBBF24',
      };
    case 'DRAFT':
    default:
      return {
        label: 'DRAFT',
        badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-400/30',
        dotColor: '#94A3B8',
      };
  }
}

export function buildQuotationWhatsAppMessage(
  quotation: Quotation,
  settings: CompanySettings
): string {
  const company = settings.companyName || 'SEWAin Aja Freezer SOC';
  const recipient = quotation.namaPic || quotation.namaPerusahaan || 'Bapak/Ibu';
  const unitLines = quotation.items
    .map((item, idx) => {
      const spec = [item.jenisUnit, item.merek, item.tipeModel].filter(Boolean).join(' ');
      const cap = item.kapasitasLiter > 0 ? ` (${item.kapasitasLiter}L)` : '';
      return `${idx + 1}. ${spec}${cap} — ${item.jumlahUnit} unit × ${item.durasiHari} hari = ${formatRupiah(item.subtotal)}`;
    })
    .join('\n');

  const parts: string[] = [
    `Halo ${recipient},`,
    `Berikut kami kirimkan *QUOTATION / PENAWARAN HARGA SEWA FREEZER* dari *${company}*:`,
    '',
    `No. Quotation : ${quotation.nomorQuotation}`,
    `Tanggal       : ${formatDateId(quotation.tanggalQuotation)}`,
    `Berlaku s/d   : ${formatDateId(quotation.berlakuHingga)}`,
    quotation.namaPerusahaan ? `Perusahaan    : ${quotation.namaPerusahaan}` : '',
    '',
    '*Rincian Unit:*',
    unitLines || '-',
    '',
    quotation.totalBiayaTambahan > 0
      ? `Biaya Tambahan: ${formatRupiah(quotation.totalBiayaTambahan)}`
      : '',
    quotation.totalDiskon > 0 ? `Total Diskon  : -${formatRupiah(quotation.totalDiskon)}` : '',
    `*GRAND TOTAL  : ${formatRupiah(quotation.grandTotal)}*`,
    '',
    'File PDF penawaran terlampir/siap dikirim. Apabila Bapak/Ibu menyetujui penawaran ini atau memerlukan penyesuaian, silakan balas pesan ini. Terima kasih.',
    `Salam hangat,`,
    company,
    settings.companyPhone ? `WA/Telp: ${settings.companyPhone}` : '',
  ];

  return parts.filter((line, idx, arr) => {
    if (line !== '') return true;
    // avoid duplicate blank lines
    return idx > 0 && arr[idx - 1] !== '';
  }).join('\n');
}
