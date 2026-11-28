import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
    'lokasiPenggunaanDefault', 'namaUsaha', 'gpsLat', 'gpsLng', 'gpsAccuracy',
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

function sanitizeForFirestore(
  collectionName: CollectionName,
  record: Record<string, unknown>
): Record<string, unknown> {
  const allowed = new Set(ALLOWED_KEYS_MAP[collectionName]);
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (!allowed.has(k)) continue;
    if (v === undefined) continue;
    if (typeof v === 'string') {
      // Enforce photo/signature vs regular text ceiling cleanly
      const isMedia =
        k.includes('foto') ||
        k.includes('Signature') ||
        k.includes('Logo') ||
        k === 'buktiFoto';
      const maxLen = isMedia ? 245000 : k === 'catatan' || k === 'catatanKondisi' || k === 'detail' ? 1000 : 500;
      clean[k] = v.length > maxLen ? v.slice(0, maxLen) : v;
    } else if (Array.isArray(v)) {
      if (k === 'fotoSlots') clean[k] = v.slice(0, 4);
      else if (k === 'fotoLokasi') clean[k] = v.slice(0, 2);
      else clean[k] = v.slice(0, 100);
    } else {
      clean[k] = v;
    }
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

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      if (collectionName === 'backup_audit_logs') {
        // Audit logs are append-only in rules
        return;
      }
      const updatePayload: Record<string, unknown> = {};
      const immutable = IMMUTABLE_ON_UPDATE[collectionName];
      for (const [k, v] of Object.entries(sanitized)) {
        if (!immutable.has(k) && k !== 'updatedAt') {
          updatePayload[k] = v;
        }
      }
      updatePayload.updatedAt = serverTimestamp();
      await updateDoc(docRef, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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
    // Queue for retry if transient network issue, rethrow permission errors
    const msg = error instanceof Error ? error.message : '';
    if (msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('unavailable')) {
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
    const msg = error instanceof Error ? error.message : '';
    if (msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('unavailable')) {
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
