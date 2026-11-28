import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ALL_COLLECTIONS,
  type BaseEntity,
  type CollectionName,
  type CompanySettings,
} from '../types';
import {
  deleteLocalRecord,
  enqueueSyncItem,
  getPendingSyncQueue,
  putLocalRecord,
  removeSyncQueueItem,
  replaceLocalCollection,
} from './offlineDb';
import { generateId } from '../utils/format';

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

function parseCoordsFromMapsUrl(url: unknown): { lat: number; lng: number } | null {
  if (typeof url !== 'string' || !url) return null;
  const osmMatch = /[?&]mlat=(-?\d+(?:\.\d+)?)&mlon=(-?\d+(?:\.\d+)?)/.exec(url);
  const gmapsMatch = /[?&](?:q|query)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(url);
  const match = osmMatch || gmapsMatch;
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function normalizeDocFromFirestore<T extends BaseEntity>(
  raw: Record<string, unknown>,
  collectionName?: CollectionName
): T {
  const out: Record<string, unknown> = { ...raw };
  if (out.createdAt instanceof Timestamp) {
    out.createdAt = out.createdAt.toDate().toISOString();
  }
  if (out.updatedAt instanceof Timestamp) {
    out.updatedAt = out.updatedAt.toDate().toISOString();
  }
  if (collectionName === 'customers') {
    const hasUsageLat = typeof out.lokasiPenggunaanLat === 'number' && Number.isFinite(out.lokasiPenggunaanLat);
    const hasUsageLng = typeof out.lokasiPenggunaanLng === 'number' && Number.isFinite(out.lokasiPenggunaanLng);
    if (!hasUsageLat || !hasUsageLng) {
      const parsed = parseCoordsFromMapsUrl(out.lokasiPenggunaanMapsUrl) || parseCoordsFromMapsUrl(out.googleMapsUrl);
      if (parsed) {
        out.lokasiPenggunaanLat = parsed.lat;
        out.lokasiPenggunaanLng = parsed.lng;
        if (!out.lokasiPenggunaanMapsUrl && typeof out.googleMapsUrl === 'string') {
          out.lokasiPenggunaanMapsUrl = out.googleMapsUrl;
        }
      }
    }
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
    'fotoLokasiFreezer', 'fotoLokasiDepan', 'catatan',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  freezer_units: [
    'id', 'userId', 'kodeUnit', 'namaUnit', 'jenisUnit', 'merek', 'model',
    'nomorSeri', 'kapasitasLiter', 'owner', 'hargaPembelian', 'cicilanPerBulan',
    'jumlahCicilanTotal', 'totalPembayaranCicilan', 'statusInvestasi',
    'kategoriSheet', 'statusUnit', 'lokasiUnit', 'kondisiUnit',
    'gpsLat', 'gpsLng', 'gpsAccuracy', 'fotoSlots', 'fotoLokasi',
    'priceList', 'maintenanceLogs', 'catatan',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  transactions: [
    'id', 'userId', 'nomorInvoice', 'customerId', 'customerNama', 'customerNik',
    'customerWa', 'lokasiPenggunaan', 'gpsLat', 'gpsLng', 'googleMapsUrl', 'tanggalMulai',
    'tanggalAkhir', 'tanggalJatuhTempo', 'durasiHari', 'subtotalSewa',
    'ongkir', 'deposit', 'diskon', 'totalTagihan', 'totalDibayar', 'sisaTagihan',
    'statusPembayaran', 'statusPenyewaan', 'namaPetugas', 'metodePembayaran',
    'parentTransactionId', 'isExtension', 'extensionHistory', 'officerAuditLogs',
    'fotoSerahTerima', 'fotoUnitFreezer', 'fotoDepanLokasi',
    'catatan', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  transaction_unit_items: [
    'id', 'userId', 'transactionId', 'unitId', 'kodeUnit', 'namaUnit',
    'programSewa', 'periodeHakMilikBulan', 'pembayaranKe', 'statusHakMilik',
    'durasiHari', 'hargaSewa', 'dibayarAlokasi', 'catatan',
    'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
  ],
  payment_proofs: [
    'id', 'userId', 'transactionId', 'customerId', 'tanggalBayar', 'nominal',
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
  photo_metadata: [
    'id', 'userId', 'entityType', 'entityId', 'slotName', 'mimeType',
    'sizeBytes', 'width', 'height', 'clientCreatedAt', 'clientUpdatedAt',
    'createdAt', 'updatedAt',
  ],
  company_settings: [
    'id', 'userId', 'companyName', 'companyTagline', 'companyAddress',
    'companyPhone', 'companyEmail', 'companyLogo', 'ownerName', 'ownerTitle',
    'ownerSignature', 'ownerSigWidth', 'ownerSigHeight', 'ownerSigOffsetX',
    'ownerSigOffsetY', 'themePreset', 'fontFamily', 'customBgColor',
    'contractClauses', 'pdfTemplate', 'paymentMethods', 'notifications',
    'photoCompression', 'clientCreatedAt', 'clientUpdatedAt', 'createdAt', 'updatedAt',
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

const CUSTOMER_STRING_MAX_LEN: Record<string, number> = {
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
  fotoKtpDepan: 940000,
  fotoKtpBelakang: 940000,
  fotoPelanggan: 940000,
  fotoLokasiFreezer: 940000,
  fotoLokasiDepan: 940000,
  catatan: 2000,
  clientCreatedAt: 64,
  clientUpdatedAt: 64,
};

const NULLABLE_NUMERIC_KEYS = new Set([
  'gpsLat',
  'gpsLng',
  'gpsAccuracy',
  'lokasiPenggunaanLat',
  'lokasiPenggunaanLng',
]);

function normalizeJenisKelamin(raw: unknown): 'Laki-laki' | 'Perempuan' | '' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('perempuan') || s === 'p' || s === 'wanita') return 'Perempuan';
  if (s.includes('laki') || s === 'l' || s === 'pria') return 'Laki-laki';
  return '';
}

function sanitizeForFirestore(
  collectionName: CollectionName,
  record: Record<string, unknown>
): Record<string, unknown> {
  const allowed = new Set(ALLOWED_KEYS_MAP[collectionName]);
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (!allowed.has(k)) continue;
    // Server timestamps are always assigned explicitly during create/update
    if (k === 'createdAt' || k === 'updatedAt') continue;
    if (v === undefined) continue;

    if (collectionName === 'customers' && k === 'jenisKelamin') {
      clean[k] = normalizeJenisKelamin(v);
      continue;
    }

    if (NULLABLE_NUMERIC_KEYS.has(k)) {
      if (v === null || v === '') {
        clean[k] = null;
      } else {
        const num = Number(v);
        clean[k] = Number.isFinite(num) ? num : null;
      }
      continue;
    }

    if (collectionName === 'customers' && k in CUSTOMER_STRING_MAX_LEN) {
      const maxLen = CUSTOMER_STRING_MAX_LEN[k];
      if (v === null) {
        clean[k] = '';
      } else {
        const str = typeof v === 'string' ? v : String(v);
        clean[k] = str.length > maxLen ? str.slice(0, maxLen) : str;
      }
      continue;
    }

    if (typeof v === 'number') {
      clean[k] = Number.isFinite(v) ? v : 0;
      continue;
    }

    if (typeof v === 'string') {
      const isSignature = k.includes('Signature');
      const isPhoto =
        k.includes('foto') ||
        k.includes('Logo') ||
        k === 'buktiFoto';
      const maxLen = isSignature
        ? 195000
        : isPhoto
          ? 445000
          : k === 'catatan' || k === 'catatanKondisi' || k === 'detail' || k === 'lokasiPenggunaan'
            ? 2000
            : k === 'googleMapsUrl' || k === 'lokasiPenggunaanMapsUrl'
              ? 2000
              : 500;
      clean[k] = v.length > maxLen ? v.slice(0, maxLen) : v;
    } else if (Array.isArray(v)) {
      if (k === 'fotoSlots') clean[k] = v.slice(0, 4);
      else if (k === 'fotoLokasi') clean[k] = v.slice(0, 2);
      else clean[k] = v.slice(0, 100);
    } else if (v === null) {
      // Avoid writing null to string/object fields that expect strings or maps
      continue;
    } else {
      clean[k] = v;
    }
  }

  if (collectionName === 'customers') {
    const rawCode = typeof clean.kodePelanggan === 'string' ? clean.kodePelanggan.trim() : '';
    clean.kodePelanggan = rawCode
      ? rawCode.slice(0, 64)
      : `CUST/SAF/${String(clean.id || '0001').slice(-6).toUpperCase()}`;
    const rawName = typeof clean.nama === 'string' ? clean.nama.trim() : '';
    clean.nama = rawName ? rawName.slice(0, 200) : 'PELANGGAN';
  }

  return clean;
}

const IMMUTABLE_ON_UPDATE: Record<CollectionName, Set<string>> = {
  customers: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  freezer_units: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  transactions: new Set(['id', 'userId', 'nomorInvoice', 'customerId', 'parentTransactionId', 'isExtension', 'createdAt', 'clientCreatedAt']),
  transaction_unit_items: new Set(['id', 'userId', 'transactionId', 'unitId', 'createdAt', 'clientCreatedAt']),
  payment_proofs: new Set(['id', 'userId', 'transactionId', 'customerId', 'createdAt', 'clientCreatedAt']),
  unit_payment_allocations: new Set(['id', 'userId', 'paymentProofId', 'transactionId', 'transactionUnitItemId', 'unitId', 'kodeUnit', 'createdAt', 'clientCreatedAt']),
  transaction_signatures: new Set(['id', 'userId', 'transactionId', 'createdAt', 'clientCreatedAt']),
  freezer_returns: new Set(['id', 'userId', 'nomorDokumen', 'transactionId', 'nomorInvoice', 'customerId', 'customerNama', 'unitId', 'kodeUnit', 'namaUnit', 'createdAt', 'clientCreatedAt']),
  photo_metadata: new Set(['id', 'userId', 'entityType', 'entityId', 'createdAt', 'clientCreatedAt']),
  company_settings: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  migration_state: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  backup_metadata: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
  backup_audit_logs: new Set(['id', 'userId', 'createdAt', 'clientCreatedAt']),
};

function summarizePayloadShape(payload: Record<string, unknown>): Record<string, string> {
  const summary: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v === null) summary[k] = 'null';
    else if (typeof v === 'string') summary[k] = `string(${v.length})`;
    else if (Array.isArray(v)) summary[k] = `array(${v.length})`;
    else summary[k] = typeof v;
  }
  return summary;
}

function buildSafeDiagnosticSuffix(
  existingData: Record<string, unknown>,
  attemptedPayload: Record<string, unknown>,
  allowedSet: Set<string>
): string {
  const missingBase = ['id', 'userId', 'kodePelanggan', 'nama', 'createdAt', 'updatedAt'].filter(
    (k) => !(k in existingData)
  );
  const extraExisting = Object.keys(existingData).filter((k) => !allowedSet.has(k));
  const largeFields = Object.entries(existingData)
    .filter(([, v]) => typeof v === 'string' && v.length > 100000)
    .map(([k, v]) => `${k}:${(v as string).length}`);
  const clientCreatedType =
    'clientCreatedAt' in existingData
      ? typeof existingData.clientCreatedAt === 'string'
        ? `str(${existingData.clientCreatedAt.length})`
        : existingData.clientCreatedAt instanceof Timestamp
          ? 'Timestamp'
          : typeof existingData.clientCreatedAt
      : 'absent';
  const createdAtType =
    'createdAt' in existingData
      ? existingData.createdAt instanceof Timestamp
        ? 'Timestamp'
        : typeof existingData.createdAt
      : 'absent';
  const attemptKeys = Object.keys(attemptedPayload);
  return ` [diag missing=${missingBase.join(',') || 'none'} createdAt=${createdAtType} clientCreatedAt=${clientCreatedType} extra=${extraExisting.join(',') || 'none'} large=${largeFields.join(',') || 'none'} attemptKeys=${attemptKeys.join(',')}]`;
}

function isTransientNetworkError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  if (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'resource-exhausted'
  ) {
    return true;
  }
  return (
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('could not reach') ||
    msg.includes('operation could not be completed') ||
    msg.includes('failed to fetch')
  );
}

function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

const LEGACY_CUSTOMER_STRING_MAX_LEN: Record<string, number> = {
  id: 128,
  userId: 128,
  kodePelanggan: 64,
  nik: 32,
  nama: 200,
  noHp: 32,
  noWa: 32,
  tempatLahir: 120,
  tanggalLahir: 32,
  alamatKtp: 500,
  rtRw: 32,
  kelurahanDesa: 120,
  kecamatan: 120,
  kabupatenKota: 120,
  provinsi: 120,
  agama: 64,
  statusPerkawinan: 64,
  pekerjaan: 120,
  kewarganegaraan: 64,
  berlakuHingga: 64,
  lokasiPenggunaanDefault: 500,
  namaUsaha: 200,
  googleMapsUrl: 500,
  fotoKtpDepan: 249000,
  fotoKtpBelakang: 249000,
  fotoPelanggan: 249000,
  fotoLokasiFreezer: 249000,
  fotoLokasiDepan: 249000,
  catatan: 1000,
  clientCreatedAt: 64,
  clientUpdatedAt: 64,
};

const LEGACY_CUSTOMER_NUMERIC_KEYS = new Set(['gpsLat', 'gpsLng', 'gpsAccuracy']);

const LEGACY_CUSTOMER_ALLOWED_KEYS = new Set([
  ...Object.keys(LEGACY_CUSTOMER_STRING_MAX_LEN),
  'jenisKelamin',
  ...LEGACY_CUSTOMER_NUMERIC_KEYS,
  'createdAt',
  'updatedAt',
]);

function buildLegacyCustomerPayload(
  source: Record<string, unknown>,
  userId: string,
  docId: string,
  isUpdate: boolean,
  existingData?: Record<string, unknown>
): Record<string, unknown> {
  const usageLat =
    typeof source.lokasiPenggunaanLat === 'number' && Number.isFinite(source.lokasiPenggunaanLat)
      ? source.lokasiPenggunaanLat
      : null;
  const usageLng =
    typeof source.lokasiPenggunaanLng === 'number' && Number.isFinite(source.lokasiPenggunaanLng)
      ? source.lokasiPenggunaanLng
      : null;
  const usageMapsUrl =
    typeof source.lokasiPenggunaanMapsUrl === 'string' && source.lokasiPenggunaanMapsUrl.trim()
      ? source.lokasiPenggunaanMapsUrl.trim()
      : usageLat !== null && usageLng !== null
        ? `https://www.openstreetmap.org/?mlat=${usageLat.toFixed(6)}&mlon=${usageLng.toFixed(6)}#map=17/${usageLat.toFixed(6)}/${usageLng.toFixed(6)}`
        : '';

  const merged: Record<string, unknown> = {
    ...source,
    id: docId,
    userId,
    // Persist usage-location coordinates inside legacy googleMapsUrl (and gpsLat/gpsLng fallback)
    googleMapsUrl:
      usageMapsUrl ||
      (typeof source.googleMapsUrl === 'string' ? source.googleMapsUrl : ''),
    gpsLat:
      typeof source.gpsLat === 'number' && Number.isFinite(source.gpsLat)
        ? source.gpsLat
        : usageLat,
    gpsLng:
      typeof source.gpsLng === 'number' && Number.isFinite(source.gpsLng)
        ? source.gpsLng
        : usageLng,
  };

  const out: Record<string, unknown> = {};
  const immutable = IMMUTABLE_ON_UPDATE.customers;

  for (const [k, maxLen] of Object.entries(LEGACY_CUSTOMER_STRING_MAX_LEN)) {
    if (isUpdate && immutable.has(k)) continue;
    const raw = merged[k];
    if (raw === undefined || raw === null) {
      if (!isUpdate) out[k] = '';
      continue;
    }
    const str = typeof raw === 'string' ? raw : String(raw);
    const isPhotoField = k.startsWith('foto');
    let safeVal = str;
    if (str.length > maxLen) {
      if (isPhotoField) {
        // Avoid corrupting base64 JPEG by slicing; keep existing valid photo if present
        const existingPhoto = existingData?.[k];
        if (isUpdate && typeof existingPhoto === 'string' && existingPhoto.length <= maxLen) {
          continue;
        }
        safeVal = '';
      } else {
        safeVal = str.slice(0, maxLen);
      }
    }
    if (isUpdate && existingData && existingData[k] === safeVal) continue;
    out[k] = safeVal;
  }

  // Strictly normalize jenisKelamin to original allowed enum ['Laki-laki', 'Perempuan', '']
  const normGender = normalizeJenisKelamin(merged.jenisKelamin);
  if (!isUpdate || !existingData || existingData.jenisKelamin !== normGender) {
    out.jenisKelamin = normGender;
  }

  // Omit/delete null numeric fields so even non-null-tolerant optNum rules pass
  for (const k of LEGACY_CUSTOMER_NUMERIC_KEYS) {
    const raw = merged[k];
    const hasFinite =
      raw !== undefined && raw !== null && raw !== '' && Number.isFinite(Number(raw));
    if (!hasFinite) {
      if (isUpdate && existingData && k in existingData) {
        out[k] = deleteField();
      }
      continue;
    }
    const numVal = Number(raw);
    if (isUpdate && existingData && existingData[k] === numVal) continue;
    out[k] = numVal;
  }

  // On update, delete any keys on existingData outside the strict 37-key legacy allowlist
  if (isUpdate && existingData) {
    for (const existingKey of Object.keys(existingData)) {
      if (!LEGACY_CUSTOMER_ALLOWED_KEYS.has(existingKey)) {
        out[existingKey] = deleteField();
      }
    }
  }

  if (!isUpdate) {
    out.id = docId;
    out.userId = userId;
    const code = typeof out.kodePelanggan === 'string' ? out.kodePelanggan.trim() : '';
    out.kodePelanggan = code ? code.slice(0, 64) : `CUST/SAF/${docId.slice(-6).toUpperCase()}`;
    const name = typeof out.nama === 'string' ? out.nama.trim() : '';
    out.nama = name ? name.slice(0, 200) : 'PELANGGAN';
    out.createdAt = serverTimestamp();
  } else {
    if (existingData && !('id' in existingData)) out.id = docId;
    if (existingData && !('userId' in existingData)) out.userId = userId;
    if (existingData && !('createdAt' in existingData)) out.createdAt = serverTimestamp();
    if (typeof out.kodePelanggan === 'string' && !out.kodePelanggan.trim()) {
      delete out.kodePelanggan;
    }
    if (typeof out.nama === 'string' && !out.nama.trim()) {
      delete out.nama;
    }
  }
  out.updatedAt = serverTimestamp();
  return out;
}

export async function pushDocToCloud(
  userId: string,
  collectionName: CollectionName,
  record: BaseEntity
): Promise<void> {
  const path = `users/${userId}/${collectionName}/${record.id}`;
  const docRef = doc(db, 'users', userId, collectionName, record.id);
  const sanitized = sanitizeForFirestore(collectionName, {
    ...record,
    userId,
    id: record.id,
  });

  let snap;
  try {
    try {
      snap = await getDocFromServer(docRef);
    } catch (serverReadErr) {
      if (isTransientNetworkError(serverReadErr)) {
        snap = await getDoc(docRef);
      } else {
        throw serverReadErr;
      }
    }
  } catch (error) {
    if (isTransientNetworkError(error)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(docRef, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    } catch (error) {
      if (isTransientNetworkError(error)) {
        throw error;
      }
      if (collectionName === 'customers' && isPermissionDeniedError(error)) {
        try {
          const legacyCreate = buildLegacyCustomerPayload(
            record as unknown as Record<string, unknown>,
            userId,
            record.id,
            false
          );
          await setDoc(docRef, legacyCreate);
          return;
        } catch (retryErr) {
          console.warn('Firestore CREATE legacy fallback failed:', path, summarizePayloadShape(sanitized));
          handleFirestoreError(retryErr, OperationType.CREATE, path);
        }
      }
      console.warn('Firestore CREATE shape diagnostic:', path, summarizePayloadShape(sanitized));
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  if (collectionName === 'backup_audit_logs') {
    // Audit logs are append-only in rules
    return;
  }

  const existingData = (snap.data() || {}) as Record<string, unknown>;
  const allowedSet = new Set(ALLOWED_KEYS_MAP[collectionName]);
  const immutable = IMMUTABLE_ON_UPDATE[collectionName];

  // Merge any existing mutable fields missing from record through the sanitizer
  // so legacy malformed values on existing docs get healed automatically.
  const definedRecordEntries: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record as unknown as Record<string, unknown>)) {
    if (v !== undefined) definedRecordEntries[k] = v;
  }
  const mergedForSanitize: Record<string, unknown> = {
    ...existingData,
    ...definedRecordEntries,
    userId,
    id: record.id,
  };
  const healedSanitized = sanitizeForFirestore(collectionName, mergedForSanitize);

  const updatePayload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(healedSanitized)) {
    if (!immutable.has(k) && k !== 'updatedAt') {
      // Only transmit fields whose value actually differs from existingData
      if (!(k in existingData) || existingData[k] !== v) {
        updatePayload[k] = v;
      }
    }
  }

  // Self-heal missing required base fields or malformed clientCreatedAt on legacy documents
  if (!('id' in existingData)) {
    updatePayload.id = record.id;
  }
  if (!('userId' in existingData)) {
    updatePayload.userId = userId;
  }
  if (!('createdAt' in existingData)) {
    updatePayload.createdAt = serverTimestamp();
  }
  if (
    'clientCreatedAt' in existingData &&
    (typeof existingData.clientCreatedAt !== 'string' || existingData.clientCreatedAt.length > 64)
  ) {
    updatePayload.clientCreatedAt = String(record.clientCreatedAt || new Date().toISOString()).slice(0, 64);
  }

  // Remove any legacy/unknown keys left on existing doc so strict hasOnly rules pass
  for (const existingKey of Object.keys(existingData)) {
    if (!allowedSet.has(existingKey)) {
      updatePayload[existingKey] = deleteField();
    }
  }

  updatePayload.updatedAt = serverTimestamp();

  try {
    await updateDoc(docRef, updatePayload);
  } catch (error) {
    if (isTransientNetworkError(error)) {
      throw error;
    }
    if (collectionName === 'customers' && isPermissionDeniedError(error)) {
      try {
        const legacyUpdate = buildLegacyCustomerPayload(
          mergedForSanitize,
          userId,
          record.id,
          true,
          existingData
        );
        await updateDoc(docRef, legacyUpdate);
        return;
      } catch (retryErr) {
        const diag = buildSafeDiagnosticSuffix(existingData, updatePayload, allowedSet);
        console.warn('Firestore UPDATE legacy fallback failed:', path, diag);
        const enrichedErr = new Error(
          `${retryErr instanceof Error ? retryErr.message : String(retryErr)}${diag}`
        );
        handleFirestoreError(enrichedErr, OperationType.UPDATE, path);
      }
    }
    const diag = buildSafeDiagnosticSuffix(existingData, updatePayload, allowedSet);
    console.warn('Firestore UPDATE shape diagnostic:', path, diag);
    const enrichedErr = new Error(
      `${error instanceof Error ? error.message : String(error)}${diag}`
    );
    handleFirestoreError(enrichedErr, OperationType.UPDATE, path);
  }
}

export async function deleteDocFromCloud(
  userId: string,
  collectionName: CollectionName,
  docId: string
): Promise<void> {
  const path = `users/${userId}/${collectionName}/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, collectionName, docId));
  } catch (error) {
    if (isTransientNetworkError(error)) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertOfflineFirst<T extends BaseEntity>(
  userId: string,
  collectionName: CollectionName,
  record: T
): Promise<T> {
  const now = new Date().toISOString();
  const fullRecord: T = {
    ...record,
    userId,
    clientCreatedAt: record.clientCreatedAt || now,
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
    // Queue for retry if transient network/unavailable issue, rethrow permission errors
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
      if (!isTransientNetworkError(err)) {
        console.warn('Dropping permanently rejected sync queue item:', item.id, item.collectionName, item.docId);
        await removeSyncQueueItem(item.id);
      } else {
        console.warn('Deferred queued sync item due to transient network error:', item.id);
      }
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
          normalizeDocFromFirestore({ id: d.id, ...d.data() }, colName)
        );
        replaceLocalCollection(colName, userId, docs).catch((e) =>
          console.warn('IndexedDB mirror update failed:', e)
        );
        onCollectionUpdate(colName, docs);
      },
      (error) => {
        if (isTransientNetworkError(error)) {
          console.warn('Transient Firestore listener interruption (auto-reconnecting):', path);
          return;
        }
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
