import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  ALL_COLLECTIONS,
  type BaseEntity,
  type CollectionName,
  type CompanySettings,
} from '../types';
import {
  deleteLocalRecord,
  enqueueSyncItem,
  getLocalRecord,
  getPendingSyncQueue,
  putLocalRecord,
  removeSyncQueueItem,
  replaceLocalCollection,
} from './offlineDb';
import { generateId } from '../utils/format';
import { shrinkDataUrlToBudget } from '../utils/imageCompress';

export const DEFAULT_CONTRACT_CLAUSES: string[] = [
  'Penyewa wajib menjaga kebersihan, keamanan, dan fungsi unit freezer selama masa sewa berlangsung.',
  'Unit freezer hanya digunakan pada lokasi usaha/penggunaan yang terdaftar dalam perjanjian ini dan tidak diperkenankan dipindahtangankan tanpa izin tertulis pemilik.',
  'Pembayaran sewa dilakukan sesuai jadwal jatuh tempo yang tertera pada invoice. Keterlambatan pembayaran dapat dikenakan penarikan unit sesuai ketentuan.',
  'Segala kerusakan akibat kelalaian penggunaan, modifikasi, atau kehilangan unit menjadi tanggung jawab penyewa.',
  'Untuk program Sewa Hak Milik, hak kepemilikan unit berpindah kepada penyewa setelah seluruh cicilan periode lunas 100% dan berita acara pelunasan diterbitkan.',
];

export function createDefaultSettings(userId: string): CompanySettings {
  const now = new Date().toISOString();
  return {
    id: 'default',
    userId,
    companyName: 'SEWAin Aja Freezer SOC',
    companyTagline: 'Layanan Sewa Freezer Profesional Wilayah Solo Raya',
    companyAddress: 'Surakarta / Solo Raya, Jawa Tengah',
    companyPhone: '0812-0000-0000',
    companyEmail: '',
    companyLogo: '',
    ownerName: 'Owner SEWAin Aja Freezer SOC',
    ownerTitle: 'Pemilik / Pengelola',
    ownerSignature: '',
    officerName: '',
    officerSignature: '',
    ownerSigWidth: 42,
    ownerSigHeight: 18,
    ownerSigOffsetX: 0,
    ownerSigOffsetY: 0,
    themePreset: 'blue-ocean',
    fontFamily: 'Plus Jakarta Sans',
    customBgColor: '#F8FAFC',
    contractClauses: DEFAULT_CONTRACT_CLAUSES,
    pdfTemplate: {
      headerTitle: 'SEWAin Aja Freezer SOC',
      contractTitle: 'SURAT PERJANJIAN SEWA FREEZER',
      footerNote: 'Terima kasih telah mempercayakan kebutuhan freezer Anda kepada SEWAin Aja Freezer SOC.',
      paperSize: 'A4',
      marginMm: 14,
      marginPreset: 'standard',
      marginTopMm: 14,
      marginBottomMm: 14,
      marginLeftMm: 14,
      marginRightMm: 14,
      fontFamily: 'helvetica',
      fontSizePt: 10,
      textColor: '#172B4D',
      mutedTextColor: '#64748B',
      headerBgColor: '#0A2540',
      headerTextColor: '#FFFFFF',
      headerBackgroundImage: '',
      headerBackgroundOpacity: 0.4,
      accentColor: '#0284C7',
      showLogo: true,
      showQris: true,
      backgroundColor: '#FFFFFF',
      backgroundImage: '',
      backgroundOpacity: 0.15,
      backgroundFit: 'cover',
    },
    paymentMethods: {
      banks: [
        { bankName: 'BCA', accountNumber: '1234567890', accountHolder: 'SEWAin Aja Freezer SOC' },
      ],
      qrisEnabled: true,
      qrisImage: '',
      cashEnabled: true,
    },
    notifications: {
      enabled: true,
      remindDaysBefore: 3,
      remindOnDueDate: true,
      remindOverdue: true,
    },
    photoCompression: {
      maxDimensionPx: 900,
      quality: 0.72,
    },
    clientCreatedAt: now,
    clientUpdatedAt: now,
  };
}

function normalizeDocFromFirestore<T extends BaseEntity>(raw: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...raw };
  if (out.createdAt instanceof Timestamp) {
    out.createdAt = out.createdAt.toDate().toISOString();
  }
  if (out.updatedAt instanceof Timestamp) {
    out.updatedAt = out.updatedAt.toDate().toISOString();
  }
  return out as T;
}

const ALLOWED_KEYS_MAP: Record<CollectionName, string[]> = {
  customers: [
    'id', 'userId', 'kodePelanggan', 'nik', 'nama', 'noHp', 'noWa',
    'tempatLahir', 'tanggalLahir', 'jenisKelamin', 'alamatKtp', 'rtRw',
    'kelurahanDesa', 'kecamatan', 'kabupatenKota', 'provinsi', 'agama',
    'statusPerkawinan', 'pekerjaan', 'kewarganegaraan', 'berlakuHingga',
    'lokasiPenggunaanDefault', 'lokasiPenggunaanLat', 'lokasiPenggunaanLng', 'lokasiPenggunaanMapsUrl',
    'namaUsaha', 'gpsLat', 'gpsLng', 'gpsAccuracy',
    'googleMapsUrl', 'fotoKtpDepan', 'fotoKtpBelakang', 'fotoPelanggan',
    'fotoLokasiFreezer', 'fotoLokasiDepan', 'customerSignature', 'catatan',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  freezer_units: [
    'id', 'userId', 'kodeUnit', 'namaUnit', 'jenisUnit', 'merek', 'model',
    'nomorSeri', 'kapasitasLiter', 'kapasitas', 'kodePelanggan', 'namaPelanggan',
    'owner', 'hargaPembelian', 'cicilanPerBulan',
    'jumlahCicilanTotal', 'totalPembayaranCicilan', 'statusInvestasi',
    'kategoriSheet', 'statusUnit', 'lokasiUnit', 'kondisiUnit',
    'gpsLat', 'gpsLng', 'gpsAccuracy', 'fotoSlots', 'fotoLokasi',
    'fotoUnitTransparent', 'fotoUnitOriginal', 'fotoUnitActiveMode', 'fotoUnitBgRemoved', 'fotoUnitUpdatedAt',
    'priceList', 'maintenanceLogs', 'catatan',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  transactions: [
    'id', 'userId', 'nomorInvoice', 'customerId', 'customerNama', 'customerNik',
    'customerWa', 'lokasiPenggunaan', 'gpsLat', 'gpsLng', 'googleMapsUrl', 'tanggalMulai',
    'tanggalAkhir', 'tanggalJatuhTempo', 'durasiHari', 'subtotalSewa',
    'ongkir', 'deposit', 'biayaLain', 'catatanBiayaLain', 'diskon', 'totalTagihan', 'totalDibayar', 'sisaTagihan',
    'statusPembayaran', 'statusPenyewaan', 'namaPetugas', 'metodePembayaran',
    'parentTransactionId', 'isExtension', 'extensionHistory', 'officerAuditLogs',
    'fotoSerahTerima', 'fotoUnitFreezer', 'fotoDepanLokasi',
    'quotationId', 'nomorQuotation',
    'catatan', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  transaction_unit_items: [
    'id', 'userId', 'transactionId', 'unitId', 'kodeUnit', 'namaUnit',
    'programSewa', 'periodeHakMilikBulan', 'pembayaranKe', 'statusHakMilik',
    'durasiHari', 'hargaSewa', 'dibayarAlokasi', 'catatan',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  payment_proofs: [
    'id', 'userId', 'transactionId', 'customerId', 'tanggalBayar', 'nominal', 'nonUnitAlokasi',
    'metode', 'buktiFoto', 'catatan', 'clientCreatedAt', 'clientUpdatedAt',
    'createdAt', 'updatedAt',
  ],
  unit_payment_allocations: [
    'id', 'userId', 'paymentProofId', 'transactionId', 'transactionUnitItemId',
    'unitId', 'kodeUnit', 'nominalAlokasi', 'pembayaranKeSnapshot',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  transaction_signatures: [
    'id', 'userId', 'transactionId', 'customerSignature', 'officerSignature',
    'ownerSignatureSnapshot', 'customerName', 'officerName', 'ownerName',
    'signedAt', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  freezer_returns: [
    'id', 'userId', 'nomorDokumen', 'transactionId', 'nomorInvoice',
    'customerId', 'customerNama', 'unitId', 'kodeUnit', 'namaUnit',
    'tanggalPengembalian', 'kondisiKembali', 'statusUnitBaru', 'catatanKondisi',
    'fotoSlots', 'customerSignature', 'officerSignature', 'namaPetugas',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  quotations: [
    'id', 'userId', 'nomorQuotation', 'tanggalQuotation', 'masaBerlakuHari', 'berlakuHingga',
    'status', 'customerId', 'namaPerusahaan', 'namaPic', 'noWa', 'alamatPelanggan',
    'items', 'subtotalUnit', 'totalDiskonItem', 'biayaPengiriman', 'biayaInstalasi',
    'biayaTambahanLain', 'diskonKeseluruhan', 'catatanBiaya', 'totalDiskon',
    'totalBiayaTambahan', 'grandTotal', 'manualGrandTotalOverride',
    'ketentuanPembayaran', 'ketentuanPengiriman', 'ketentuanPenggunaan',
    'ketentuanPerawatan', 'ketentuanMasaBerlaku', 'ketentuanLain',
    'convertedTransactionId', 'convertedInvoiceNumber', 'convertedAt',
    'namaSales', 'catatan', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  photo_metadata: [
    'id', 'userId', 'entityType', 'entityId', 'slotName', 'mimeType',
    'sizeBytes', 'width', 'height', 'clientCreatedAt', 'clientUpdatedAt',
    'createdAt', 'updatedAt',
  ],
  company_settings: [
    'id', 'userId', 'companyName', 'companyTagline', 'companyAddress',
    'companyPhone', 'companyEmail', 'companyLogo', 'ownerName', 'ownerTitle',
    'ownerSignature', 'officerName', 'officerSignature',
    'ownerSigWidth', 'ownerSigHeight', 'ownerSigOffsetX', 'ownerSigOffsetY',
    'themePreset', 'fontFamily', 'customBgColor', 'contractClauses', 'pdfTemplate',
    'paymentMethods', 'notifications', 'photoCompression',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  migration_state: [
    'id', 'userId', 'schemaVersion', 'lastMigratedAt', 'status',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  backup_metadata: [
    'id', 'userId', 'fileName', 'format', 'sha256', 'recordCount', 'sizeBytes',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  backup_audit_logs: [
    'id', 'userId', 'action', 'detail', 'checksum', 'status',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
};

const STRING_LIMITS_MAP: Record<string, number> = {
  id: 128,
  userId: 128,
  kodePelanggan: 64,
  nik: 64,
  nama: 200,
  noHp: 64,
  noWa: 64,
  tempatLahir: 200,
  tanggalLahir: 64,
  alamatKtp: 2000,
  rtRw: 64,
  kelurahanDesa: 200,
  kecamatan: 200,
  kabupatenKota: 200,
  provinsi: 200,
  agama: 120,
  statusPerkawinan: 120,
  pekerjaan: 200,
  kewarganegaraan: 120,
  berlakuHingga: 120,
  lokasiPenggunaanDefault: 2000,
  lokasiPenggunaanMapsUrl: 2000,
  namaUsaha: 200,
  googleMapsUrl: 2000,
  fotoKtpDepan: 950000,
  fotoKtpBelakang: 950000,
  fotoPelanggan: 950000,
  fotoLokasiFreezer: 950000,
  fotoLokasiDepan: 950000,
  catatanBiayaLain: 500,
  catatan: 2000,
  clientCreatedAt: 64,
  clientUpdatedAt: 64,
  kodeUnit: 64,
  namaUnit: 200,
  namaPelanggan: 200,
  merek: 120,
  model: 120,
  nomorSeri: 120,
  owner: 120,
  kategoriSheet: 120,
  lokasiUnit: 500,
  kondisiUnit: 300,
  nomorInvoice: 64,
  customerId: 128,
  customerNama: 200,
  customerNik: 64,
  customerWa: 64,
  lokasiPenggunaan: 2000,
  tanggalMulai: 32,
  tanggalAkhir: 32,
  tanggalJatuhTempo: 32,
  namaPetugas: 150,
  metodePembayaran: 100,
  parentTransactionId: 128,
  fotoSerahTerima: 450000,
  fotoUnitFreezer: 450000,
  fotoDepanLokasi: 450000,
  transactionId: 128,
  unitId: 128,
  tanggalBayar: 32,
  metode: 100,
  buktiFoto: 450000,
  paymentProofId: 128,
  transactionUnitItemId: 128,
  customerSignature: 200000,
  officerSignature: 200000,
  ownerSignatureSnapshot: 200000,
  customerName: 150,
  officerName: 150,
  ownerName: 150,
  signedAt: 64,
  nomorDokumen: 64,
  tanggalPengembalian: 32,
  catatanKondisi: 1000,
  entityType: 64,
  entityId: 128,
  slotName: 100,
  mimeType: 64,
  companyName: 200,
  companyTagline: 200,
  companyAddress: 500,
  companyPhone: 64,
  companyEmail: 150,
  companyLogo: 450000,
  ownerTitle: 120,
  ownerSignature: 200000,
  themePreset: 64,
  fontFamily: 64,
  customBgColor: 32,
  lastMigratedAt: 64,
  status: 64,
  fileName: 200,
  sha256: 128,
  action: 100,
  detail: 1000,
  checksum: 128,
  quotationId: 128,
  nomorQuotation: 64,
  tanggalQuotation: 32,
  namaPerusahaan: 200,
  namaPic: 200,
  alamatPelanggan: 2000,
  catatanBiaya: 1000,
  ketentuanPembayaran: 2000,
  ketentuanPengiriman: 2000,
  ketentuanPenggunaan: 2000,
  ketentuanPerawatan: 2000,
  ketentuanMasaBerlaku: 2000,
  ketentuanLain: 2000,
  convertedTransactionId: 128,
  convertedInvoiceNumber: 64,
  convertedAt: 64,
  namaSales: 150,
  fotoUnitTransparent: 450000,
  fotoUnitOriginal: 450000,
  fotoUnitActiveMode: 32,
  fotoUnitUpdatedAt: 64,
};

const ARRAY_LIMITS_MAP: Record<string, number> = {
  fotoSlots: 4,
  fotoLokasi: 2,
  priceList: 30,
  maintenanceLogs: 100,
  extensionHistory: 50,
  officerAuditLogs: 50,
  contractClauses: 50,
  items: 100,
};

const STRING_ARRAY_KEYS = new Set(['fotoSlots', 'fotoLokasi', 'contractClauses']);
const MAP_ARRAY_KEYS = new Set(['priceList', 'maintenanceLogs', 'extensionHistory', 'officerAuditLogs', 'items']);

const ENUM_VALIDATORS: Record<string, { allowed: Set<string>; fallback: string }> = {
  jenisKelamin: { allowed: new Set(['Laki-laki', 'Perempuan', '']), fallback: '' },
  jenisUnit: { allowed: new Set(['Chest Freezer', 'Showcase', 'Freezer ASI', 'Freezer lainnya', '']), fallback: 'Chest Freezer' },
  statusInvestasi: { allowed: new Set(['LIST', 'DIBAYAR SEBAGIAN', 'DONE', 'LUNAS', 'HILANG', '']), fallback: 'LIST' },
  statusUnit: {
    allowed: new Set([
      'Tersedia', 'Dipesan', 'Dalam pengiriman', 'Sedang disewa', 'Disewa',
      'Perawatan', 'Rusak', 'Dikembalikan', 'Dalam Perbaikan', 'Maintenance',
      'Tidak Aktif', 'Hilang',
    ]),
    fallback: 'Tersedia',
  },
  statusPembayaran: {
    allowed: new Set(['Belum Bayar', 'DP / Uang Muka', 'Dibayar Sebagian', 'Lunas', 'Jatuh Tempo', 'Terlambat']),
    fallback: 'Belum Bayar',
  },
  statusPenyewaan: {
    allowed: new Set(['Booking', 'Dalam Penyewaan', 'Selesai', 'Dibatalkan']),
    fallback: 'Dalam Penyewaan',
  },
  programSewa: { allowed: new Set(['Sewa Reguler', 'Sewa Hak Milik']), fallback: 'Sewa Reguler' },
  statusHakMilik: { allowed: new Set(['Berjalan', 'Lunas / Hak Milik', 'Selesai', '']), fallback: '' },
  kondisiKembali: {
    allowed: new Set([
      'Baik',
      'Rusak',
      'Hilang',
      'Baik / Normal',
      'Baik dengan catatan',
      'Rusak ringan',
      'Rusak berat',
      'Perlu pemeriksaan teknisi',
    ]),
    fallback: 'Baik',
  },
  statusUnitBaru: {
    allowed: new Set(['Tersedia', 'Maintenance', 'Hilang', 'Dalam Perbaikan']),
    fallback: 'Tersedia',
  },
  format: { allowed: new Set(['json', 'zip']), fallback: 'json' },
  fotoUnitActiveMode: { allowed: new Set(['transparent', 'original', '']), fallback: '' },
};

const NULLABLE_NUMERIC_KEYS = new Set([
  'gpsLat',
  'gpsLng',
  'gpsAccuracy',
  'lokasiPenggunaanLat',
  'lokasiPenggunaanLng',
]);

const BOOLEAN_KEYS = new Set(['isExtension', 'manualGrandTotalOverride', 'fotoUnitBgRemoved']);

const STRICT_NUMERIC_KEYS = new Set([
  'kapasitasLiter',
  'kapasitas',
  'hargaPembelian',
  'cicilanPerBulan',
  'jumlahCicilanTotal',
  'totalPembayaranCicilan',
  'durasiHari',
  'subtotalSewa',
  'ongkir',
  'deposit',
  'biayaLain',
  'diskon',
  'totalTagihan',
  'totalDibayar',
  'sisaTagihan',
  'periodeHakMilikBulan',
  'pembayaranKe',
  'hargaSewa',
  'dibayarAlokasi',
  'nominal',
  'nonUnitAlokasi',
  'nominalAlokasi',
  'pembayaranKeSnapshot',
  'sizeBytes',
  'width',
  'height',
  'ownerSigWidth',
  'ownerSigHeight',
  'ownerSigOffsetX',
  'ownerSigOffsetY',
  'schemaVersion',
  'recordCount',
  'masaBerlakuHari',
  'subtotalUnit',
  'totalDiskonItem',
  'biayaPengiriman',
  'biayaInstalasi',
  'biayaTambahanLain',
  'diskonKeseluruhan',
  'totalDiskon',
  'totalBiayaTambahan',
  'grandTotal',
]);

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function getUtf8ByteLength(str: string): number {
  if (!utf8Encoder) return str.length;
  return utf8Encoder.encode(str).length;
}

function truncateUtf8(str: string, maxBytes: number): string {
  if (getUtf8ByteLength(str) <= maxBytes) return str;
  if (!utf8Encoder) return str.slice(0, maxBytes);
  let low = 0;
  let high = str.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (utf8Encoder.encode(str.slice(0, mid)).length <= maxBytes) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return str.slice(0, low);
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!valuesEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
  const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
    if (!valuesEqual(objA[k], objB[k])) return false;
  }
  return true;
}

function sanitizePlainObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (typeof v === 'number') {
      out[k] = Number.isFinite(v) ? v : 0;
    } else if (Array.isArray(v)) {
      out[k] = v.filter((item) => item !== undefined);
    } else if (v !== null && typeof v === 'object') {
      out[k] = sanitizePlainObject(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeForFirestore(
  collectionName: CollectionName,
  record: Record<string, unknown>
): Record<string, unknown> {
  const allowed = new Set(ALLOWED_KEYS_MAP[collectionName]);
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (!allowed.has(k)) continue;
    if (v === undefined) continue;

    if (k === 'status' && collectionName === 'backup_audit_logs') {
      const s = typeof v === 'string' ? v : '';
      clean[k] = ['SUCCESS', 'WARNING', 'FAILED'].includes(s) ? s : 'SUCCESS';
      continue;
    }

    if (k === 'status' && collectionName === 'quotations') {
      const s = typeof v === 'string' ? v : '';
      clean[k] = ['DRAFT', 'TERKIRIM', 'DISETUJUI', 'DITOLAK', 'KADALUWARSA'].includes(s) ? s : 'DRAFT';
      continue;
    }

    if (k in ENUM_VALIDATORS) {
      const rule = ENUM_VALIDATORS[k];
      const strVal = typeof v === 'string' ? v : '';
      clean[k] = rule.allowed.has(strVal) ? strVal : rule.fallback;
      continue;
    }

    if (BOOLEAN_KEYS.has(k)) {
      clean[k] = v === null ? null : Boolean(v);
      continue;
    }

    if (NULLABLE_NUMERIC_KEYS.has(k)) {
      if (v === null || v === '') {
        clean[k] = null;
      } else {
        const num = typeof v === 'number' ? v : Number(v);
        clean[k] = Number.isFinite(num) ? num : null;
      }
      continue;
    }

    if (STRICT_NUMERIC_KEYS.has(k)) {
      if (v === null && k !== 'nominal' && k !== 'nominalAlokasi' && k !== 'schemaVersion') {
        clean[k] = null;
      } else {
        const num = typeof v === 'number' ? v : Number(v);
        let safeNum = Number.isFinite(num) ? num : 0;
        if ((k === 'nominal' || k === 'nominalAlokasi' || k === 'nonUnitAlokasi') && safeNum < 0) safeNum = 0;
        if (k === 'schemaVersion' && safeNum < 1) safeNum = 1;
        clean[k] = safeNum;
      }
      continue;
    }

    if (k in STRING_LIMITS_MAP && k !== 'createdAt' && k !== 'updatedAt') {
      if (v === null) {
        clean[k] = null;
      } else {
        const strVal = typeof v === 'string' ? v : String(v);
        const maxLen =
          k === 'catatan' && (collectionName === 'transaction_unit_items' || collectionName === 'payment_proofs')
            ? 500
            : k === 'catatan' && collectionName === 'freezer_units'
              ? 1000
              : (STRING_LIMITS_MAP[k] ?? 500);
        clean[k] = truncateUtf8(strVal, maxLen);
      }
      continue;
    }

    if (typeof v === 'string') {
      const maxLen =
        k === 'catatan' && (collectionName === 'transaction_unit_items' || collectionName === 'payment_proofs')
          ? 500
          : k === 'catatan' && collectionName === 'freezer_units'
            ? 1000
            : (STRING_LIMITS_MAP[k] ?? 500);
      clean[k] = truncateUtf8(v, maxLen);
    } else if (typeof v === 'number') {
      clean[k] = Number.isFinite(v) ? v : 0;
    } else if (Array.isArray(v)) {
      const maxItems = ARRAY_LIMITS_MAP[k] ?? 100;
      if (STRING_ARRAY_KEYS.has(k)) {
        clean[k] = v
          .filter((item): item is string => typeof item === 'string')
          .slice(0, maxItems);
      } else if (MAP_ARRAY_KEYS.has(k)) {
        clean[k] = v
          .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item))
          .slice(0, maxItems)
          .map((item) => sanitizePlainObject(item));
      } else {
        clean[k] = v.slice(0, maxItems);
      }
    } else if (v !== null && typeof v === 'object' && k !== 'createdAt' && k !== 'updatedAt') {
      clean[k] = sanitizePlainObject(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }

  // Ensure non-empty required strings across collections
  const safeId = String(clean.id || 'doc').replace(/[^a-zA-Z0-9_-]/g, '') || 'doc';
  clean.id = safeId.slice(0, 128);

  if (collectionName === 'customers') {
    if (!clean.kodePelanggan || typeof clean.kodePelanggan !== 'string' || !clean.kodePelanggan.trim()) {
      clean.kodePelanggan = `CUST-${safeId.slice(0, 20)}`.slice(0, 64);
    }
    if (!clean.nama || typeof clean.nama !== 'string' || !clean.nama.trim()) {
      clean.nama = String(clean.kodePelanggan).slice(0, 200);
    }
  } else if (collectionName === 'freezer_units') {
    if (!clean.kodeUnit || typeof clean.kodeUnit !== 'string' || !clean.kodeUnit.trim()) {
      clean.kodeUnit = safeId.slice(0, 64);
    }
    if (!clean.namaUnit || typeof clean.namaUnit !== 'string' || !clean.namaUnit.trim()) {
      clean.namaUnit = String(clean.kodeUnit).slice(0, 200);
    }
    if (!clean.statusUnit || typeof clean.statusUnit !== 'string' || !ENUM_VALIDATORS.statusUnit.allowed.has(clean.statusUnit)) {
      clean.statusUnit = ENUM_VALIDATORS.statusUnit.fallback;
    }
    const capLit = Number(clean.kapasitasLiter ?? clean.kapasitas);
    const capAlias = Number(clean.kapasitas ?? clean.kapasitasLiter);
    clean.kapasitasLiter = Number.isFinite(capLit) ? capLit : 0;
    clean.kapasitas = Number.isFinite(capAlias) ? capAlias : clean.kapasitasLiter;
    clean.kodePelanggan = typeof clean.kodePelanggan === 'string' ? clean.kodePelanggan.slice(0, 64) : '';
    clean.namaPelanggan = typeof clean.namaPelanggan === 'string' ? clean.namaPelanggan.slice(0, 200) : '';
  } else if (collectionName === 'transactions') {
    if (!clean.nomorInvoice || typeof clean.nomorInvoice !== 'string' || !clean.nomorInvoice.trim()) {
      clean.nomorInvoice = `INV-${safeId.slice(0, 24)}`.slice(0, 64);
    }
    if (!clean.customerId || typeof clean.customerId !== 'string' || !clean.customerId.trim()) {
      clean.customerId = `cust_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (!clean.statusPembayaran || typeof clean.statusPembayaran !== 'string' || !ENUM_VALIDATORS.statusPembayaran.allowed.has(clean.statusPembayaran)) {
      clean.statusPembayaran = ENUM_VALIDATORS.statusPembayaran.fallback;
    }
    if (!clean.statusPenyewaan || typeof clean.statusPenyewaan !== 'string' || !ENUM_VALIDATORS.statusPenyewaan.allowed.has(clean.statusPenyewaan)) {
      clean.statusPenyewaan = ENUM_VALIDATORS.statusPenyewaan.fallback;
    }
  } else if (collectionName === 'transaction_unit_items') {
    if (!clean.transactionId || typeof clean.transactionId !== 'string' || !clean.transactionId.trim()) {
      clean.transactionId = `tx_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (!clean.unitId || typeof clean.unitId !== 'string' || !clean.unitId.trim()) {
      clean.unitId = `unit_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (!clean.programSewa || typeof clean.programSewa !== 'string' || !ENUM_VALIDATORS.programSewa.allowed.has(clean.programSewa)) {
      clean.programSewa = ENUM_VALIDATORS.programSewa.fallback;
    }
  } else if (collectionName === 'payment_proofs') {
    if (!clean.transactionId || typeof clean.transactionId !== 'string' || !clean.transactionId.trim()) {
      clean.transactionId = `tx_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (typeof clean.nominal !== 'number' || !Number.isFinite(clean.nominal) || clean.nominal < 0) {
      clean.nominal = 0;
    }
  } else if (collectionName === 'unit_payment_allocations') {
    if (!clean.paymentProofId || typeof clean.paymentProofId !== 'string' || !clean.paymentProofId.trim()) {
      clean.paymentProofId = `pay_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (!clean.transactionId || typeof clean.transactionId !== 'string' || !clean.transactionId.trim()) {
      clean.transactionId = `tx_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (!clean.unitId || typeof clean.unitId !== 'string' || !clean.unitId.trim()) {
      clean.unitId = `unit_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (typeof clean.nominalAlokasi !== 'number' || !Number.isFinite(clean.nominalAlokasi) || clean.nominalAlokasi < 0) {
      clean.nominalAlokasi = 0;
    }
  } else if (collectionName === 'transaction_signatures') {
    if (!clean.transactionId || typeof clean.transactionId !== 'string' || !clean.transactionId.trim()) {
      clean.transactionId = `tx_${safeId.slice(0, 24)}`.slice(0, 128);
    }
  } else if (collectionName === 'freezer_returns') {
    if (!clean.nomorDokumen || typeof clean.nomorDokumen !== 'string' || !clean.nomorDokumen.trim()) {
      clean.nomorDokumen = `RET-${safeId.slice(0, 24)}`.slice(0, 64);
    }
    if (!clean.transactionId || typeof clean.transactionId !== 'string' || !clean.transactionId.trim()) {
      clean.transactionId = `tx_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (!clean.unitId || typeof clean.unitId !== 'string' || !clean.unitId.trim()) {
      clean.unitId = `unit_${safeId.slice(0, 24)}`.slice(0, 128);
    }
    if (!clean.kondisiKembali || typeof clean.kondisiKembali !== 'string' || !ENUM_VALIDATORS.kondisiKembali.allowed.has(clean.kondisiKembali)) {
      clean.kondisiKembali = ENUM_VALIDATORS.kondisiKembali.fallback;
    }
  } else if (collectionName === 'quotations') {
    if (!clean.nomorQuotation || typeof clean.nomorQuotation !== 'string' || !clean.nomorQuotation.trim()) {
      clean.nomorQuotation = `QTN-${safeId.slice(0, 24)}`.slice(0, 64);
    }
    if (!clean.status || typeof clean.status !== 'string' || !['DRAFT', 'TERKIRIM', 'DISETUJUI', 'DITOLAK', 'KADALUWARSA'].includes(clean.status)) {
      clean.status = 'DRAFT';
    }
    if (!Array.isArray(clean.items)) {
      clean.items = [];
    }
  } else if (collectionName === 'photo_metadata') {
    if (!clean.entityType || typeof clean.entityType !== 'string' || !clean.entityType.trim()) {
      clean.entityType = 'other';
    }
    if (!clean.entityId || typeof clean.entityId !== 'string' || !clean.entityId.trim()) {
      clean.entityId = safeId.slice(0, 128);
    }
    if (!clean.slotName || typeof clean.slotName !== 'string' || !clean.slotName.trim()) {
      clean.slotName = 'photo';
    }
  } else if (collectionName === 'company_settings') {
    if (!clean.companyName || typeof clean.companyName !== 'string' || !clean.companyName.trim()) {
      clean.companyName = 'SEWAin Aja Freezer SOC';
    }
  } else if (collectionName === 'migration_state') {
    if (typeof clean.schemaVersion !== 'number' || !Number.isFinite(clean.schemaVersion) || clean.schemaVersion < 1) {
      clean.schemaVersion = 1;
    }
    if (!clean.status || typeof clean.status !== 'string' || !clean.status.trim()) {
      clean.status = 'completed';
    }
  } else if (collectionName === 'backup_metadata') {
    if (!clean.fileName || typeof clean.fileName !== 'string' || !clean.fileName.trim()) {
      clean.fileName = `backup_${safeId}.json`.slice(0, 200);
    }
    if (!clean.format || typeof clean.format !== 'string' || !ENUM_VALIDATORS.format.allowed.has(clean.format)) {
      clean.format = ENUM_VALIDATORS.format.fallback;
    }
    if (!clean.sha256 || typeof clean.sha256 !== 'string' || clean.sha256.trim().length < 16) {
      clean.sha256 = '0000000000000000';
    }
  } else if (collectionName === 'backup_audit_logs') {
    if (!clean.action || typeof clean.action !== 'string' || !clean.action.trim()) {
      clean.action = 'AUDIT';
    }
    if (!clean.status || typeof clean.status !== 'string' || !['SUCCESS', 'WARNING', 'FAILED'].includes(clean.status)) {
      clean.status = 'SUCCESS';
    }
  }

  return clean;
}

const IMMUTABLE_ON_UPDATE: Record<CollectionName, Set<string>> = {
  customers: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  freezer_units: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  transactions: new Set(['id', 'userId', 'nomorInvoice', 'parentTransactionId', 'isExtension', 'createdAt', 'clientCreatedAt']),
  transaction_unit_items: new Set(['id', 'userId', 'transactionId', 'unitId', 'createdAt', 'clientCreatedAt']),
  payment_proofs: new Set(['id', 'userId', 'transactionId', 'customerId', 'createdAt', 'clientCreatedAt']),
  unit_payment_allocations: new Set(['id', 'userId', 'paymentProofId', 'transactionId', 'transactionUnitItemId', 'unitId', 'kodeUnit', 'createdAt', 'clientCreatedAt']),
  transaction_signatures: new Set(['id', 'userId', 'transactionId', 'createdAt', 'clientCreatedAt']),
  freezer_returns: new Set(['id', 'userId', 'nomorDokumen', 'transactionId', 'nomorInvoice', 'customerId', 'customerNama', 'unitId', 'kodeUnit', 'namaUnit', 'createdAt', 'clientCreatedAt']),
  quotations: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  photo_metadata: new Set(['id', 'userId', 'entityType', 'entityId', 'createdAt', 'clientCreatedAt']),
  company_settings: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  migration_state: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  backup_metadata: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  backup_audit_logs: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
};

const REQUIRED_KEYS_MAP: Record<CollectionName, string[]> = {
  customers: ['id', 'userId', 'kodePelanggan', 'nama'],
  freezer_units: ['id', 'userId', 'kodeUnit', 'namaUnit', 'statusUnit'],
  transactions: ['id', 'userId', 'nomorInvoice', 'customerId', 'statusPembayaran', 'statusPenyewaan'],
  transaction_unit_items: ['id', 'userId', 'transactionId', 'unitId', 'programSewa'],
  payment_proofs: ['id', 'userId', 'transactionId', 'nominal'],
  unit_payment_allocations: ['id', 'userId', 'paymentProofId', 'transactionId', 'unitId', 'nominalAlokasi'],
  transaction_signatures: ['id', 'userId', 'transactionId'],
  freezer_returns: ['id', 'userId', 'nomorDokumen', 'transactionId', 'unitId', 'kondisiKembali'],
  quotations: ['id', 'userId', 'nomorQuotation', 'status'],
  photo_metadata: ['id', 'userId', 'entityType', 'entityId', 'slotName'],
  company_settings: ['id', 'userId', 'companyName'],
  migration_state: ['id', 'userId', 'schemaVersion', 'status'],
  backup_metadata: ['id', 'userId', 'fileName', 'format', 'sha256'],
  backup_audit_logs: ['id', 'userId', 'action', 'status'],
};

function getPayloadDiagnostics(
  collectionName: CollectionName,
  payload: Record<string, unknown>,
  requireAll = true
): { missingKeys: string[]; invalidKeys: string[] } {
  const allowed = new Set(ALLOWED_KEYS_MAP[collectionName]);
  const missingKeys: string[] = [];
  const invalidKeys: string[] = [];

  if (requireAll) {
    for (const reqKey of REQUIRED_KEYS_MAP[collectionName]) {
      const val = payload[reqKey];
      if (val === undefined || val === null || (typeof val === 'string' && !val.trim())) {
        missingKeys.push(reqKey);
      }
    }
  }

  for (const [k, v] of Object.entries(payload)) {
    if (!allowed.has(k)) {
      invalidKeys.push(k);
    } else if (v === undefined || (typeof v === 'number' && !Number.isFinite(v))) {
      invalidKeys.push(k);
    }
  }

  return { missingKeys, invalidKeys };
}

const SAFE_FIRESTORE_DOC_BYTES = 900_000;

const IMAGE_DATA_KEYS = new Set<string>([
  'fotoKtpDepan',
  'fotoKtpBelakang',
  'fotoPelanggan',
  'fotoLokasiFreezer',
  'fotoLokasiDepan',
  'fotoSerahTerima',
  'fotoUnitFreezer',
  'fotoDepanLokasi',
  'buktiFoto',
  'customerSignature',
  'officerSignature',
  'ownerSignatureSnapshot',
  'ownerSignature',
  'companyLogo',
  'fotoUnitTransparent',
  'fotoUnitOriginal',
]);

const IMAGE_ARRAY_KEYS = new Set<string>(['fotoSlots', 'fotoLokasi']);

function estimatePayloadBytes(obj: Record<string, unknown>): number {
  try {
    return new TextEncoder().encode(JSON.stringify(obj)).length;
  } catch {
    return JSON.stringify(obj).length * 2;
  }
}

/**
 * Guarantees every image & signature field is a self-contained base64 Data URL (never a `blob:` URL)
 * and keeps total Firestore document size safely below Firestore's 1 MiB hard limit so cloud sync
 * NEVER drops photos or signatures when multiple slots are populated.
 */
async function enforceFirestoreDocByteBudget(
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { ...payload };

  // Strip any accidental transient blob: URLs
  for (const key of IMAGE_DATA_KEYS) {
    const val = out[key];
    if (typeof val === 'string' && val.startsWith('blob:')) {
      out[key] = '';
    }
  }
  for (const arrKey of IMAGE_ARRAY_KEYS) {
    const arr = out[arrKey];
    if (Array.isArray(arr)) {
      out[arrKey] = arr.map((item) => (typeof item === 'string' && item.startsWith('blob:') ? '' : item));
    }
  }

  let totalBytes = estimatePayloadBytes(out);
  if (totalBytes <= SAFE_FIRESTORE_DOC_BYTES) {
    return out;
  }

  // Collect all populated data:image/... slots and proportionally shrink oversized ones
  type SlotRef =
    | { kind: 'field'; key: string; value: string }
    | { kind: 'array'; key: string; index: number; value: string };

  const slots: SlotRef[] = [];
  for (const key of IMAGE_DATA_KEYS) {
    const val = out[key];
    if (typeof val === 'string' && val.startsWith('data:image/')) {
      slots.push({ kind: 'field', key, value: val });
    }
  }
  for (const arrKey of IMAGE_ARRAY_KEYS) {
    const arr = out[arrKey];
    if (Array.isArray(arr)) {
      arr.forEach((item, index) => {
        if (typeof item === 'string' && item.startsWith('data:image/')) {
          slots.push({ kind: 'array', key: arrKey, index, value: item });
        }
      });
    }
  }

  if (slots.length === 0) return out;

  const totalMediaChars = slots.reduce((sum, s) => sum + s.value.length, 0);
  const nonMediaBytes = Math.max(0, totalBytes - totalMediaChars);
  const availableMediaChars = Math.max(60_000, SAFE_FIRESTORE_DOC_BYTES - nonMediaBytes - 20_000);
  const perSlotCap = Math.max(35_000, Math.floor(availableMediaChars / slots.length));

  for (const slot of slots) {
    if (slot.value.length <= perSlotCap) continue;
    const shrunk = await shrinkDataUrlToBudget(slot.value, perSlotCap);
    if (slot.kind === 'field') {
      out[slot.key] = shrunk;
    } else {
      const arr = [...(out[slot.key] as string[])];
      arr[slot.index] = shrunk;
      out[slot.key] = arr;
    }
  }

  totalBytes = estimatePayloadBytes(out);
  if (totalBytes > SAFE_FIRESTORE_DOC_BYTES) {
    // Second pass with tighter ceiling if still slightly over budget
    const tighterCap = Math.max(25_000, Math.floor(perSlotCap * 0.72));
    for (const slot of slots) {
      const currentVal =
        slot.kind === 'field'
          ? String(out[slot.key] || '')
          : String(((out[slot.key] as string[]) || [])[slot.index] || '');
      if (currentVal.length <= tighterCap) continue;
      const shrunk = await shrinkDataUrlToBudget(currentVal, tighterCap);
      if (slot.kind === 'field') {
        out[slot.key] = shrunk;
      } else {
        const arr = [...(out[slot.key] as string[])];
        arr[slot.index] = shrunk;
        out[slot.key] = arr;
      }
    }
  }

  return out;
}

function isTransientNetworkError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('aborted')
  );
}

export async function pushDocToCloud(
  userId: string,
  collectionName: CollectionName,
  record: BaseEntity
): Promise<void> {
  const path = `users/${userId}/${collectionName}/${record.id}`;
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== userId) {
    handleFirestoreError(
      new Error(
        `Auth UID mismatch before cloud write: signed-in uid="${currentUid ?? 'null'}" does not match target path "${path}".`
      ),
      OperationType.WRITE,
      path
    );
  }

  const docRef = doc(db, 'users', userId, collectionName, record.id);
  const budgetedRecord = await enforceFirestoreDocByteBudget({
    ...(record as unknown as Record<string, unknown>),
    userId,
    id: record.id,
  });
  const sanitized = sanitizeForFirestore(collectionName, budgetedRecord);

  let activeOperation = OperationType.WRITE;
  let diagnostics: { missingKeys: string[]; invalidKeys: string[] } = getPayloadDiagnostics(
    collectionName,
    sanitized,
    true
  );

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      activeOperation = OperationType.CREATE;
      const createPayload: Record<string, unknown> = {
        ...sanitized,
        clientCreatedAt:
          typeof sanitized.clientCreatedAt === 'string' && sanitized.clientCreatedAt.trim()
            ? sanitized.clientCreatedAt
            : new Date().toISOString(),
        clientUpdatedAt: new Date().toISOString(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      diagnostics = getPayloadDiagnostics(collectionName, createPayload, true);
      await setDoc(docRef, createPayload, { merge: true });
    } else {
      activeOperation = OperationType.UPDATE;
      if (collectionName === 'backup_audit_logs') {
        // Audit logs are append-only in rules
        return;
      }
      const existingData = (snap.data() || {}) as Record<string, unknown>;
      const allowedKeys = new Set(ALLOWED_KEYS_MAP[collectionName]);
      const hasLegacyExtraKeys = Object.keys(existingData).some((k) => !allowedKeys.has(k));
      const immutable = IMMUTABLE_ON_UPDATE[collectionName];

      const requiredKeys = new Set(REQUIRED_KEYS_MAP[collectionName]);
      const preservedImmutableOverrides: Record<string, unknown> = {};
      for (const immKey of immutable) {
        if (
          immKey !== 'createdAt' &&
          immKey !== 'clientCreatedAt' &&
          immKey in existingData &&
          existingData[immKey] !== undefined
        ) {
          const existingVal = existingData[immKey];
          const isRequiredEmpty =
            requiredKeys.has(immKey) &&
            (existingVal === null || (typeof existingVal === 'string' && !existingVal.trim()));
          const isInvalidBool = immKey === 'isExtension' && existingVal !== null && typeof existingVal !== 'boolean';
          const maxImmLen = STRING_LIMITS_MAP[immKey];
          const isInvalidStr =
            immKey !== 'isExtension' &&
            existingVal !== null &&
            (typeof existingVal !== 'string' || (maxImmLen ? existingVal.length > maxImmLen : false));
          if (!isRequiredEmpty && !isInvalidBool && !isInvalidStr) {
            preservedImmutableOverrides[immKey] = existingVal;
          }
        }
      }

      // Preserve existing fields & original clientCreatedAt; only update mutable/missing fields
      const definedRecordFields = Object.fromEntries(
        Object.entries(record).filter(([, v]) => v !== undefined)
      );
      const budgetedMerged = await enforceFirestoreDocByteBudget({
        ...existingData,
        ...definedRecordFields,
        ...preservedImmutableOverrides,
        userId,
        id: record.id,
      });
      const mergedClean = sanitizeForFirestore(collectionName, budgetedMerged);

      const hasValidExistingClientCreatedAt =
        typeof existingData.clientCreatedAt === 'string' && existingData.clientCreatedAt.length <= 64;
      const shouldFixInvalidClientCreatedAt =
        'clientCreatedAt' in existingData && !hasValidExistingClientCreatedAt;
      const preservedClientCreatedAt = hasValidExistingClientCreatedAt
        ? (existingData.clientCreatedAt as string)
        : typeof sanitized.clientCreatedAt === 'string' && sanitized.clientCreatedAt.length <= 64
          ? sanitized.clientCreatedAt
          : new Date().toISOString();

      const existingFieldNeedsRepair = (k: string): boolean => {
        if (!(k in existingData) || existingData[k] === undefined) return true;
        const val = existingData[k];
        if (
          requiredKeys.has(k) &&
          (val === null || (typeof val === 'string' && !val.trim()))
        ) {
          return true;
        }
        if (k === 'id' && val !== record.id) return true;
        if (k === 'isExtension' && val !== null && typeof val !== 'boolean') return true;
        if (k in ENUM_VALIDATORS) {
          if (typeof val !== 'string' || !ENUM_VALIDATORS[k].allowed.has(val)) return true;
        }
        if (NULLABLE_NUMERIC_KEYS.has(k) || STRICT_NUMERIC_KEYS.has(k)) {
          if (val !== null && (typeof val !== 'number' || !Number.isFinite(val))) return true;
          if ((k === 'nominal' || k === 'nominalAlokasi' || k === 'nonUnitAlokasi') && (typeof val !== 'number' || val < 0)) return true;
        }
        if (k in STRING_LIMITS_MAP && k !== 'createdAt' && k !== 'updatedAt') {
          if (val !== null) {
            if (typeof val !== 'string') return true;
            const maxLen =
              k === 'catatan' && (collectionName === 'transaction_unit_items' || collectionName === 'payment_proofs')
                ? 500
                : k === 'catatan' && collectionName === 'freezer_units'
                  ? 1000
                  : (STRING_LIMITS_MAP[k] ?? 500);
            if (getUtf8ByteLength(val) > maxLen) return true;
          }
        }
        if (STRING_ARRAY_KEYS.has(k) && val !== null) {
          if (!Array.isArray(val) || val.length > (ARRAY_LIMITS_MAP[k] ?? 100)) return true;
          if (val.length > 0 && typeof val[0] !== 'string') return true;
        }
        if (MAP_ARRAY_KEYS.has(k) && val !== null) {
          if (!Array.isArray(val) || val.length > (ARRAY_LIMITS_MAP[k] ?? 100)) return true;
          if (val.length > 0 && (typeof val[0] !== 'object' || val[0] === null || Array.isArray(val[0]))) {
            return true;
          }
        }
        return false;
      };

      const updatePayload: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(mergedClean)) {
        const needsRepair = existingFieldNeedsRepair(k);
        if (k === 'id' || k === 'userId') {
          if (needsRepair) {
            updatePayload[k] = v;
          }
          continue;
        }
        if (k === 'clientCreatedAt') {
          if (shouldFixInvalidClientCreatedAt) {
            updatePayload.clientCreatedAt = preservedClientCreatedAt;
          }
          continue;
        }
        if (k === 'createdAt' || k === 'updatedAt') continue;
        if (!immutable.has(k) || needsRepair) {
          if (needsRepair || !valuesEqual(existingData[k], v)) {
            updatePayload[k] = v;
          }
        }
      }
      updatePayload.clientUpdatedAt = new Date().toISOString();
      updatePayload.updatedAt = serverTimestamp();

      try {
        if (hasLegacyExtraKeys) {
          const preservedCreatedAt =
            'createdAt' in existingData ? existingData.createdAt : serverTimestamp();
          const fullReplacement: Record<string, unknown> = {
            ...mergedClean,
            ...preservedImmutableOverrides,
            ...('clientCreatedAt' in existingData || hasValidExistingClientCreatedAt
              ? { clientCreatedAt: preservedClientCreatedAt }
              : {}),
            clientUpdatedAt: updatePayload.clientUpdatedAt,
            createdAt: preservedCreatedAt,
            updatedAt: serverTimestamp(),
          };
          diagnostics = getPayloadDiagnostics(collectionName, fullReplacement, true);
          await setDoc(docRef, fullReplacement);
        } else {
          diagnostics = getPayloadDiagnostics(collectionName, mergedClean, true);
          await setDoc(docRef, updatePayload, { merge: true });
        }
      } catch (updateErr) {
        const postMerge: Record<string, unknown> = {
          ...existingData,
          ...updatePayload,
        };
        const ruleFails: string[] = [];
        if (!auth.currentUser?.emailVerified) ruleFails.push('emailVerified=false');
        if (postMerge.id !== record.id) ruleFails.push(`idMismatch(${String(postMerge.id)}!=${record.id})`);
        if (postMerge.userId !== userId) ruleFails.push(`uidMismatch(${String(postMerge.userId)}!=${userId})`);
        if ('userId' in existingData && postMerge.userId !== existingData.userId) ruleFails.push('extUidDiff');
        if ('id' in existingData && existingData.id !== record.id && postMerge.id !== existingData.id) {
          ruleFails.push('extIdDiff');
        }
        if (!('createdAt' in existingData)) ruleFails.push('noCreatedAt');
        const allowedSet = new Set(ALLOWED_KEYS_MAP[collectionName]);
        const extraPostKeys = Object.keys(postMerge).filter((k) => !allowedSet.has(k));
        if (extraPostKeys.length) ruleFails.push(`extra:${extraPostKeys.join(',')}`);
        const missingReq = REQUIRED_KEYS_MAP[collectionName].filter((rk) => {
          const val = postMerge[rk];
          return val === undefined || val === null || (typeof val === 'string' && getUtf8ByteLength(val) < 1);
        });
        if (missingReq.length) ruleFails.push(`req:${missingReq.join(',')}`);
        for (const [k, val] of Object.entries(postMerge)) {
          if (k === 'createdAt' || k === 'updatedAt' || val === null || val === undefined) continue;
          if (k in ENUM_VALIDATORS && (typeof val !== 'string' || !ENUM_VALIDATORS[k].allowed.has(val))) {
            ruleFails.push(`enum:${k}=${String(val)}`);
          } else if (
            k in STRING_LIMITS_MAP &&
            (typeof val !== 'string' ||
              getUtf8ByteLength(val) >
                (k === 'catatan' && (collectionName === 'transaction_unit_items' || collectionName === 'payment_proofs')
                  ? 500
                  : k === 'catatan' && collectionName === 'freezer_units'
                    ? 1000
                    : STRING_LIMITS_MAP[k]))
          ) {
            ruleFails.push(`str:${k}(${typeof val})`);
          } else if ((STRICT_NUMERIC_KEYS.has(k) || NULLABLE_NUMERIC_KEYS.has(k)) && typeof val !== 'number') {
            ruleFails.push(`num:${k}(${typeof val})`);
          } else if (BOOLEAN_KEYS.has(k) && typeof val !== 'boolean') {
            ruleFails.push(`bool:${k}(${typeof val})`);
          }
        }
        const updateMsg = updateErr instanceof Error ? updateErr.message : String(updateErr);
        const enrichedErr = new Error(
          `ruleFails=[${ruleFails.join(';')}] updKeys=[${Object.keys(updatePayload).join(',')}] legacyExtra=${hasLegacyExtraKeys} | ${updateMsg}`
        );
        handleFirestoreError(enrichedErr, activeOperation, path, diagnostics);
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('{') && error.message.includes('"operationType"')) {
      throw error;
    }
    handleFirestoreError(error, activeOperation, path, diagnostics);
  }
}

export async function deleteDocFromCloud(
  userId: string,
  collectionName: CollectionName,
  docId: string
): Promise<void> {
  const path = `users/${userId}/${collectionName}/${docId}`;
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== userId) {
    handleFirestoreError(
      new Error(
        `Auth UID mismatch before cloud delete: signed-in uid="${currentUid ?? 'null'}" does not match target path "${path}".`
      ),
      OperationType.DELETE,
      path
    );
  }
  try {
    await deleteDoc(doc(db, 'users', userId, collectionName, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCollectionFromCloud(
  userId: string,
  collectionName: CollectionName,
  knownDocIds: string[] = []
): Promise<number> {
  const path = `users/${userId}/${collectionName}`;
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== userId) {
    handleFirestoreError(
      new Error(
        `Auth UID mismatch before cloud collection delete: signed-in uid="${currentUid ?? 'null'}" does not match target path "${path}".`
      ),
      OperationType.DELETE,
      path
    );
  }

  try {
    const colRef = collection(db, 'users', userId, collectionName);
    const snap = await getDocs(colRef);
    const idSet = new Set<string>(knownDocIds.filter(Boolean));
    for (const d of snap.docs) {
      idSet.add(d.id);
    }

    const allIds = Array.from(idSet);
    if (allIds.length === 0) return 0;

    const BATCH_LIMIT = 400;
    for (let i = 0; i < allIds.length; i += BATCH_LIMIT) {
      const chunk = allIds.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'users', userId, collectionName, id));
      }
      await batch.commit();
    }
    return allIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertOfflineFirst<T extends BaseEntity>(
  userId: string,
  collectionName: CollectionName,
  record: T
): Promise<T> {
  const now = new Date().toISOString();
  const existingLocal = await getLocalRecord<T>(collectionName, record.id).catch(() => undefined);
  const preservedClientCreatedAt =
    (typeof existingLocal?.clientCreatedAt === 'string' && existingLocal.clientCreatedAt.trim()
      ? existingLocal.clientCreatedAt
      : undefined) ||
    (typeof record.clientCreatedAt === 'string' && record.clientCreatedAt.trim()
      ? record.clientCreatedAt
      : undefined) ||
    now;

  const fullRecord: T = {
    ...(existingLocal || {}),
    ...record,
    userId,
    clientCreatedAt: preservedClientCreatedAt,
    clientUpdatedAt: now,
  };

  // 1. Instant local IndexedDB write
  await putLocalRecord(collectionName, fullRecord);

  // 2. Cloud sync or queue if offline
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueSyncItem({
      id: generateId('sync'),
      collectionName,
      docId: fullRecord.id,
      action: 'upsert',
      payload: fullRecord as unknown as Record<string, unknown>,
      createdAt: now,
    });
    return fullRecord;
  }

  try {
    await pushDocToCloud(userId, collectionName, fullRecord);
  } catch (error) {
    // Queue for retry if transient network issue, rethrow permission errors
    if (isTransientNetworkError(error)) {
      await enqueueSyncItem({
        id: generateId('sync'),
        collectionName,
        docId: fullRecord.id,
        action: 'upsert',
        payload: fullRecord as unknown as Record<string, unknown>,
        createdAt: now,
      });
    } else {
      throw error;
    }
  }
  return fullRecord;
}

export async function deleteOfflineFirst(
  userId: string,
  collectionName: CollectionName,
  docId: string
): Promise<void> {
  await deleteLocalRecord(collectionName, docId);
  const now = new Date().toISOString();

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueSyncItem({
      id: generateId('sync'),
      collectionName,
      docId,
      action: 'delete',
      createdAt: now,
    });
    return;
  }

  try {
    await deleteDocFromCloud(userId, collectionName, docId);
  } catch (error) {
    if (isTransientNetworkError(error)) {
      await enqueueSyncItem({
        id: generateId('sync'),
        collectionName,
        docId,
        action: 'delete',
        createdAt: now,
      });
    } else {
      throw error;
    }
  }
}

export async function flushSyncQueue(userId: string): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  const items = await getPendingSyncQueue();
  let flushed = 0;
  for (const item of items) {
    try {
      if (item.action === 'upsert' && item.payload) {
        await pushDocToCloud(userId, item.collectionName, item.payload as unknown as BaseEntity);
      } else if (item.action === 'delete') {
        await deleteDocFromCloud(userId, item.collectionName, item.docId);
      }
      await removeSyncQueueItem(item.id);
      flushed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('permission-denied') || msg.toLowerCase().includes('missing or insufficient permissions')) {
        // Remove permanently rejected queue item to avoid endless retry errors on boot
        await removeSyncQueueItem(item.id);
      }
      console.error('Failed to flush queued sync item:', item.id, err);
    }
  }
  return flushed;
}

export function subscribeUserCollections(
  userId: string,
  onCollectionUpdate: (collectionName: CollectionName, records: BaseEntity[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const unsubscribers: Unsubscribe[] = [];

  for (const colName of ALL_COLLECTIONS) {
    const path = `users/${userId}/${colName}`;
    const q = query(collection(db, 'users', userId, colName), where('userId', '==', userId));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) =>
          normalizeDocFromFirestore({ id: d.id, ...d.data() })
        );
        replaceLocalCollection(colName, userId, docs).catch((e) =>
          console.warn('IndexedDB mirror update failed:', e)
        );
        onCollectionUpdate(colName, docs);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );
    unsubscribers.push(unsub);
  }

  return () => {
    for (const u of unsubscribers) {
      u();
    }
  };
}
