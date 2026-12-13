import type {
  FreezerReturn,
  FreezerUnit,
  MaintenanceLog,
  RentalStatus,
  ReturnCondition,
  Transaction,
  TransactionUnitItem,
} from '../types';
import { generateId, toUpperText } from './format';

export type SimpleReturnCondition = 'Baik' | 'Rusak' | 'Hilang';

export interface ReturnConditionOutcome {
  condition: SimpleReturnCondition;
  label: string;
  shortDesc: string;
  statusUnitBaru: 'Tersedia' | 'Maintenance' | 'Hilang';
  kondisiUnitText: string;
  defaultLokasi: string;
  photoRequired: boolean;
  noteRequired: boolean;
}

export const SIMPLE_RETURN_OUTCOMES: Record<SimpleReturnCondition, ReturnConditionOutcome> = {
  Baik: {
    condition: 'Baik',
    label: 'Baik',
    shortDesc: 'Langsung masuk Unit Tersedia agar bisa disewakan kembali',
    statusUnitBaru: 'Tersedia',
    kondisiUnitText: 'BAIK / NORMAL',
    defaultLokasi: 'GUDANG SOLO',
    photoRequired: true,
    noteRequired: false,
  },
  Rusak: {
    condition: 'Rusak',
    label: 'Rusak',
    shortDesc: 'Masuk Unit Maintenance — tidak bisa disewakan selama perbaikan',
    statusUnitBaru: 'Maintenance',
    kondisiUnitText: 'RUSAK (DALAM MAINTENANCE)',
    defaultLokasi: 'WORKSHOP MAINTENANCE',
    photoRequired: true,
    noteRequired: true,
  },
  Hilang: {
    condition: 'Hilang',
    label: 'Hilang',
    shortDesc: 'Masuk Unit Hilang agar bisa segera ditindaklanjuti',
    statusUnitBaru: 'Hilang',
    kondisiUnitText: 'HILANG (PERLU TINDAK LANJUT)',
    defaultLokasi: 'HILANG - PERLU TINDAK LANJUT',
    photoRequired: false,
    noteRequired: true,
  },
};

export function mapReturnConditionToUnitStatus(
  condition: ReturnCondition
): 'Tersedia' | 'Maintenance' | 'Hilang' {
  if (condition === 'Hilang') return 'Hilang';
  if (
    condition === 'Rusak' ||
    condition === 'Rusak ringan' ||
    condition === 'Rusak berat' ||
    condition === 'Perlu pemeriksaan teknisi'
  ) {
    return 'Maintenance';
  }
  return 'Tersedia';
}

export function validateUnitReturnInput(params: {
  unitId: string;
  alreadyReturnedUnitIds: Set<string>;
  kondisi: SimpleReturnCondition;
  fotoSlots: string[];
  customerSignature: string;
  catatanKondisi: string;
}): { ok: true } | { ok: false; error: string } {
  if (!params.unitId) {
    return { ok: false, error: 'Pilih unit freezer yang dikembalikan terlebih dahulu.' };
  }
  if (params.alreadyReturnedUnitIds.has(params.unitId)) {
    return { ok: false, error: 'Unit ini sudah tercatat dikembalikan pada transaksi ini.' };
  }

  const outcome = SIMPLE_RETURN_OUTCOMES[params.kondisi];
  if (!outcome) {
    return { ok: false, error: 'Pilih kondisi unit (Baik, Rusak, atau Hilang).' };
  }

  const validPhotos = (params.fotoSlots || []).filter((p) => typeof p === 'string' && p.trim().length > 0);
  if (outcome.photoRequired && validPhotos.length === 0) {
    return {
      ok: false,
      error: 'Wajib unggah minimal 1 foto verifikasi unit yang dikembalikan.',
    };
  }

  if (!params.customerSignature || !params.customerSignature.startsWith('data:image/')) {
    return {
      ok: false,
      error: 'Wajib melengkapi tanda tangan pelanggan sebagai bukti pengembalian unit.',
    };
  }

  const cleanNote = (params.catatanKondisi || '').trim();
  if (outcome.noteRequired && cleanNote.length < 3) {
    return {
      ok: false,
      error:
        params.kondisi === 'Rusak'
          ? 'Isi keterangan kerusakan unit agar tim maintenance dapat menindaklanjuti.'
          : 'Isi keterangan/kronologi unit hilang agar dapat ditindaklanjuti.',
    };
  }

  return { ok: true };
}

export function buildUpdatedUnitAfterReturn(params: {
  unit: FreezerUnit;
  condition: SimpleReturnCondition;
  catatanKondisi: string;
  tanggalPengembalian: string;
  namaPetugas: string;
  nomorDokumen: string;
  customerNama: string;
  nomorInvoice: string;
}): FreezerUnit {
  const { unit, condition, catatanKondisi, tanggalPengembalian, namaPetugas, nomorDokumen, customerNama, nomorInvoice } = params;
  const outcome = SIMPLE_RETURN_OUTCOMES[condition];
  const noteUpper = toUpperText(catatanKondisi);
  const existingLogs: MaintenanceLog[] = Array.isArray(unit.maintenanceLogs) ? unit.maintenanceLogs : [];

  const nextLogs: MaintenanceLog[] =
    condition === 'Rusak'
      ? [
          ...existingLogs,
          {
            id: generateId('mnt'),
            tanggal: tanggalPengembalian,
            jenisServis: 'PENGEMBALIAN UNIT RUSAK',
            teknisi: toUpperText(namaPetugas) || 'PETUGAS',
            biaya: 0,
            catatan: toUpperText(
              `[${nomorDokumen} / ${nomorInvoice}] ${noteUpper || 'UNIT DIKEMBALIKAN DALAM KONDISI RUSAK'}`
            ),
          },
        ]
      : existingLogs;

  const nextCatatan =
    condition === 'Hilang'
      ? toUpperText(
          `[HILANG - ${nomorDokumen} / ${nomorInvoice} / ${customerNama}] ${noteUpper || 'PERLU TINDAK LANJUT'}`
        )
      : condition === 'Rusak'
        ? toUpperText(
            `[MAINTENANCE - ${nomorDokumen}] ${noteUpper || 'UNIT RUSAK SAAT PENGEMBALIAN'}`
          )
        : noteUpper || unit.catatan || '';

  return {
    ...unit,
    statusUnit: outcome.statusUnitBaru,
    kondisiUnit: noteUpper
      ? toUpperText(`${outcome.kondisiUnitText} - ${noteUpper}`).slice(0, 280)
      : outcome.kondisiUnitText,
    lokasiUnit:
      condition === 'Hilang'
        ? toUpperText(unit.lokasiUnit || outcome.defaultLokasi)
        : outcome.defaultLokasi,
    gpsLat: condition === 'Hilang' ? unit.gpsLat ?? null : null,
    gpsLng: condition === 'Hilang' ? unit.gpsLng ?? null : null,
    kodePelanggan: condition === 'Hilang' ? unit.kodePelanggan || '' : '',
    namaPelanggan: condition === 'Hilang' ? unit.namaPelanggan || toUpperText(customerNama) : '',
    maintenanceLogs: nextLogs,
    catatan: nextCatatan,
  };
}

export function resolveTransactionRentalStatusAfterReturn(params: {
  transaction: Transaction;
  txItems: TransactionUnitItem[];
  existingReturns: FreezerReturn[];
  newlyReturnedUnitId: string;
}): { allUnitsReturned: boolean; nextStatusPenyewaan: RentalStatus } {
  const returnedUnitIds = new Set(
    params.existingReturns
      .filter((r) => r.transactionId === params.transaction.id)
      .map((r) => r.unitId)
  );
  returnedUnitIds.add(params.newlyReturnedUnitId);

  const allUnitsReturned =
    params.txItems.length > 0 && params.txItems.every((item) => returnedUnitIds.has(item.unitId));

  return {
    allUnitsReturned,
    nextStatusPenyewaan: allUnitsReturned ? 'Selesai' : params.transaction.statusPenyewaan,
  };
}
