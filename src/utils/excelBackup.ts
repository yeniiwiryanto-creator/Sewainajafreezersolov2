import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import type { AppDataState, Customer, FreezerUnit } from '../types';
import { sha256Hex } from './format';

export function exportRowsToSpreadsheet(
  rows: Record<string, unknown>[],
  fileBaseName: string,
  format: 'xlsx' | 'csv'
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, `${fileBaseName}.csv`);
  } else {
    XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
  }
}

export async function parseSpreadsheetFile(file: File): Promise<Record<string, unknown>[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });
}

export interface DuplicatePreviewResult<T> {
  newItems: T[];
  duplicates: Array<{ incoming: T; matchKey: string; existingId: string }>;
}

export function detectUnitDuplicates(
  rows: Record<string, unknown>[],
  existingUnits: FreezerUnit[],
  userId: string,
  generateIdFn: (prefix: string) => string
): DuplicatePreviewResult<FreezerUnit> {
  const byCode = new Map(existingUnits.map((u) => [u.kodeUnit.trim().toLowerCase(), u]));
  const newItems: FreezerUnit[] = [];
  const duplicates: Array<{ incoming: FreezerUnit; matchKey: string; existingId: string }> = [];

  for (const row of rows) {
    const kodeUnit = String(row.kodeUnit || row['Kode Unit'] || row.kode || '').trim();
    const namaUnit = String(row.namaUnit || row['Nama Unit'] || row.nama || '').trim();
    if (!kodeUnit && !namaUnit) continue;

    const unit: FreezerUnit = {
      id: generateIdFn('unit'),
      userId,
      kodeUnit: kodeUnit || `UNIT-${Math.floor(Math.random() * 9000 + 1000)}`,
      namaUnit: namaUnit || kodeUnit,
      jenisUnit: (['Chest Freezer', 'Showcase', 'Freezer ASI', 'Freezer lainnya'].includes(
        String(row.jenisUnit || row['Jenis Unit'] || '')
      )
        ? String(row.jenisUnit || row['Jenis Unit'])
        : 'Chest Freezer') as FreezerUnit['jenisUnit'],
      merek: String(row.merek || row['Merek'] || ''),
      model: String(row.model || row['Model'] || ''),
      nomorSeri: String(row.nomorSeri || row['Nomor Seri'] || ''),
      kapasitasLiter: Number(row.kapasitasLiter || row['Kapasitas (L)'] || 0) || 0,
      owner: String(row.owner || row['Owner'] || 'Internal'),
      hargaPembelian: Number(row.hargaPembelian || row['Harga Pembelian'] || 0) || 0,
      cicilanPerBulan: Number(row.cicilanPerBulan || row['Cicilan/Bulan'] || 0) || 0,
      jumlahCicilanTotal: Number(row.jumlahCicilanTotal || row['Jumlah Cicilan'] || 0) || 0,
      totalPembayaranCicilan: Number(row.totalPembayaranCicilan || row['Total Cicilan Dibayar'] || 0) || 0,
      statusInvestasi: 'LIST',
      kategoriSheet: String(row.kategoriSheet || row['Kategori Sheet'] || 'Umum'),
      statusUnit: 'Tersedia',
      lokasiUnit: String(row.lokasiUnit || row['Lokasi Unit'] || 'Gudang Solo'),
      kondisiUnit: String(row.kondisiUnit || row['Kondisi'] || 'Baik'),
      fotoSlots: [],
      fotoLokasi: [],
      priceList: [],
      maintenanceLogs: [],
      catatan: String(row.catatan || row['Catatan'] || ''),
    };

    const match = byCode.get(unit.kodeUnit.toLowerCase());
    if (match) {
      duplicates.push({ incoming: { ...unit, id: match.id }, matchKey: unit.kodeUnit, existingId: match.id });
    } else {
      newItems.push(unit);
    }
  }

  return { newItems, duplicates };
}

export function detectCustomerDuplicates(
  rows: Record<string, unknown>[],
  existingCustomers: Customer[],
  userId: string,
  generateIdFn: (prefix: string) => string,
  generateCodeFn: (codes: string[]) => string
): DuplicatePreviewResult<Customer> {
  const byNik = new Map(
    existingCustomers.filter((c) => c.nik).map((c) => [c.nik.trim(), c])
  );
  const usedCodes = existingCustomers.map((c) => c.kodePelanggan);
  const newItems: Customer[] = [];
  const duplicates: Array<{ incoming: Customer; matchKey: string; existingId: string }> = [];

  for (const row of rows) {
    const nama = String(row.nama || row['Nama'] || row['Nama Pelanggan'] || '').trim();
    const nik = String(row.nik || row['NIK'] || '').replace(/\s+/g, '');
    if (!nama) continue;

    const kode = String(row.kodePelanggan || row['Kode Pelanggan'] || '').trim() || generateCodeFn(usedCodes);
    usedCodes.push(kode);

    const cust: Customer = {
      id: generateIdFn('cust'),
      userId,
      kodePelanggan: kode,
      nik,
      nama,
      noHp: String(row.noHp || row['No HP'] || ''),
      noWa: String(row.noWa || row['No WA'] || row.noHp || row['No HP'] || ''),
      tempatLahir: String(row.tempatLahir || row['Tempat Lahir'] || ''),
      tanggalLahir: String(row.tanggalLahir || row['Tanggal Lahir'] || ''),
      jenisKelamin:
        row.jenisKelamin === 'Laki-laki' || row.jenisKelamin === 'Perempuan'
          ? row.jenisKelamin
          : '',
      alamatKtp: String(row.alamatKtp || row['Alamat KTP'] || ''),
      rtRw: String(row.rtRw || row['RT/RW'] || ''),
      kelurahanDesa: String(row.kelurahanDesa || row['Kelurahan'] || ''),
      kecamatan: String(row.kecamatan || row['Kecamatan'] || ''),
      kabupatenKota: String(row.kabupatenKota || row['Kab/Kota'] || ''),
      provinsi: String(row.provinsi || row['Provinsi'] || 'Jawa Tengah'),
      agama: String(row.agama || row['Agama'] || ''),
      statusPerkawinan: String(row.statusPerkawinan || row['Status Perkawinan'] || ''),
      pekerjaan: String(row.pekerjaan || row['Pekerjaan'] || ''),
      kewarganegaraan: String(row.kewarganegaraan || 'WNI'),
      berlakuHingga: String(row.berlakuHingga || 'SEUMUR HIDUP'),
      lokasiPenggunaanDefault: String(row.lokasiPenggunaanDefault || row['Lokasi Penggunaan'] || ''),
      namaUsaha: String(row.namaUsaha || row['Nama Usaha'] || ''),
      googleMapsUrl: '',
      fotoKtpDepan: '',
      fotoKtpBelakang: '',
      fotoPelanggan: '',
      fotoLokasiFreezer: '',
      fotoLokasiDepan: '',
      customerSignature: '',
      catatan: String(row.catatan || ''),
    };

    const match = nik ? byNik.get(nik) : undefined;
    if (match) {
      duplicates.push({
        incoming: { ...cust, id: match.id, kodePelanggan: match.kodePelanggan },
        matchKey: nik,
        existingId: match.id,
      });
    } else {
      newItems.push(cust);
    }
  }

  return { newItems, duplicates };
}

export interface BackupArchivePayload {
  app: 'SEWAin Aja Freezer SOC';
  schemaVersion: number;
  exportedAt: string;
  sha256?: string;
  collections: AppDataState;
}

export async function createBackupArchive(
  data: AppDataState,
  format: 'json' | 'zip'
): Promise<{ fileName: string; sha256: string; sizeBytes: number; recordCount: number }> {
  const exportedAt = new Date().toISOString();
  const payloadCore = {
    app: 'SEWAin Aja Freezer SOC' as const,
    schemaVersion: 1,
    exportedAt,
    collections: data,
  };
  const coreJson = JSON.stringify(payloadCore, null, 2);
  const checksum = await sha256Hex(coreJson);

  const fullEnvelope: BackupArchivePayload = {
    ...payloadCore,
    sha256: checksum,
  };
  const fullJson = JSON.stringify(fullEnvelope, null, 2);
  const recordCount = Object.values(data).reduce((sum, arr) => sum + arr.length, 0);
  const dateTag = exportedAt.slice(0, 10);

  if (format === 'json') {
    const fileName = `SEWAin_Freezer_Backup_${dateTag}.json`;
    const blob = new Blob([fullJson], { type: 'application/json' });
    triggerDownload(blob, fileName);
    return { fileName, sha256: checksum, sizeBytes: blob.size, recordCount };
  }

  const zip = new JSZip();
  zip.file('backup.json', fullJson);
  zip.file('checksum.sha256', `${checksum}  backup.json\n`);
  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const fileName = `SEWAin_Freezer_Backup_${dateTag}.zip`;
  triggerDownload(zipBlob, fileName);
  return { fileName, sha256: checksum, sizeBytes: zipBlob.size, recordCount };
}

export async function parseAndVerifyBackupFile(
  file: File
): Promise<{ valid: boolean; checksum: string; expectedChecksum?: string; data?: AppDataState; error?: string }> {
  try {
    let rawJson = '';
    if (file.name.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const jsonFile = zip.file('backup.json');
      if (!jsonFile) {
        return { valid: false, checksum: '', error: 'File backup.json tidak ditemukan dalam arsip ZIP.' };
      }
      rawJson = await jsonFile.async('string');
    } else {
      rawJson = await file.text();
    }

    const parsed = JSON.parse(rawJson) as BackupArchivePayload;
    if (!parsed || !parsed.collections) {
      return { valid: false, checksum: '', error: 'Struktur file backup tidak valid.' };
    }

    const expectedChecksum = parsed.sha256;
    const coreCopy = {
      app: parsed.app,
      schemaVersion: parsed.schemaVersion,
      exportedAt: parsed.exportedAt,
      collections: parsed.collections,
    };
    const actualChecksum = await sha256Hex(JSON.stringify(coreCopy, null, 2));

    if (expectedChecksum && expectedChecksum !== actualChecksum) {
      return {
        valid: false,
        checksum: actualChecksum,
        expectedChecksum,
        error: 'Checksum SHA-256 tidak cocok! File backup mungkin rusak atau dimodifikasi.',
      };
    }

    return {
      valid: true,
      checksum: actualChecksum,
      expectedChecksum,
      data: parsed.collections,
    };
  } catch (err) {
    return {
      valid: false,
      checksum: '',
      error: err instanceof Error ? err.message : 'Gagal membaca file backup.',
    };
  }
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
