export type CollectionName =
  | 'customers'
  | 'freezer_units'
  | 'transactions'
  | 'transaction_unit_items'
  | 'payment_proofs'
  | 'unit_payment_allocations'
  | 'transaction_signatures'
  | 'freezer_returns'
  | 'quotations'
  | 'photo_metadata'
  | 'company_settings'
  | 'migration_state'
  | 'backup_metadata'
  | 'backup_audit_logs';

export const ALL_COLLECTIONS: CollectionName[] = [
  'customers',
  'freezer_units',
  'transactions',
  'transaction_unit_items',
  'payment_proofs',
  'unit_payment_allocations',
  'transaction_signatures',
  'freezer_returns',
  'quotations',
  'photo_metadata',
  'company_settings',
  'migration_state',
  'backup_metadata',
  'backup_audit_logs',
];

export type UnitKind =
  | 'Chest Freezer'
  | 'Showcase'
  | 'Freezer ASI'
  | 'Freezer lainnya';

export const UNIT_KINDS: UnitKind[] = [
  'Chest Freezer',
  'Showcase',
  'Freezer ASI',
  'Freezer lainnya',
];

export const UNIT_BRAND_PRESETS = [
  'Gea',
  'Maspion',
  'Midea',
  'Modena',
] as const;

export type InvestmentStatus =
  | 'LIST'
  | 'DIBAYAR SEBAGIAN'
  | 'DONE'
  | 'LUNAS'
  | 'HILANG';

export const INVESTMENT_STATUSES: InvestmentStatus[] = [
  'LIST',
  'DIBAYAR SEBAGIAN',
  'DONE',
  'LUNAS',
  'HILANG',
];

export type UnitStatus =
  | 'Tersedia'
  | 'Dipesan'
  | 'Dalam pengiriman'
  | 'Sedang disewa'
  | 'Disewa'
  | 'Perawatan'
  | 'Rusak'
  | 'Dikembalikan'
  | 'Dalam Perbaikan'
  | 'Maintenance'
  | 'Tidak Aktif'
  | 'Hilang';

export const UNIT_STATUSES: UnitStatus[] = [
  'Tersedia',
  'Dipesan',
  'Dalam pengiriman',
  'Sedang disewa',
  'Disewa',
  'Perawatan',
  'Rusak',
  'Dikembalikan',
  'Dalam Perbaikan',
  'Maintenance',
  'Tidak Aktif',
  'Hilang',
];

export type RentalProgram = 'Sewa Reguler' | 'Sewa Hak Milik';

export const HAK_MILIK_PERIODS = [6, 12, 15, 18, 19, 20, 24] as const;

export type PaymentStatus =
  | 'Belum Bayar'
  | 'DP / Uang Muka'
  | 'Dibayar Sebagian'
  | 'Lunas'
  | 'Jatuh Tempo'
  | 'Terlambat';

export const PAYMENT_STATUSES: PaymentStatus[] = [
  'Belum Bayar',
  'DP / Uang Muka',
  'Dibayar Sebagian',
  'Lunas',
  'Jatuh Tempo',
  'Terlambat',
];

export type RentalStatus =
  | 'Booking'
  | 'Dalam Penyewaan'
  | 'Selesai'
  | 'Dibatalkan';

export const RENTAL_STATUSES: RentalStatus[] = [
  'Booking',
  'Dalam Penyewaan',
  'Selesai',
  'Dibatalkan',
];

export type ReturnCondition =
  | 'Baik'
  | 'Rusak'
  | 'Hilang'
  | 'Baik / Normal'
  | 'Baik dengan catatan'
  | 'Rusak ringan'
  | 'Rusak berat'
  | 'Perlu pemeriksaan teknisi';

export const RETURN_CONDITIONS: ReturnCondition[] = [
  'Baik',
  'Rusak',
  'Hilang',
  'Baik / Normal',
  'Baik dengan catatan',
  'Rusak ringan',
  'Rusak berat',
  'Perlu pemeriksaan teknisi',
];

export type QuotationStatus =
  | 'DRAFT'
  | 'TERKIRIM'
  | 'DISETUJUI'
  | 'DITOLAK'
  | 'KADALUWARSA';

export const QUOTATION_STATUSES: QuotationStatus[] = [
  'DRAFT',
  'TERKIRIM',
  'DISETUJUI',
  'DITOLAK',
  'KADALUWARSA',
];

export const QUOTATION_DURATION_OPTIONS = [3, 7, 14, 30, 60, 90] as const;

export interface BaseEntity {
  id: string;
  userId: string;
  clientCreatedAt?: string;
  clientUpdatedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UnitPriceTier {
  id: string;
  durasiHari: number;
  programSewa: RentalProgram;
  harga: number;
  label?: string;
}

export interface MaintenanceLog {
  id: string;
  tanggal: string;
  jenisServis: string;
  teknisi: string;
  biaya: number;
  catatan: string;
}

export interface FreezerUnit extends BaseEntity {
  kodeUnit: string;
  namaUnit: string;
  jenisUnit: UnitKind;
  merek: string;
  model: string;
  nomorSeri: string;
  kapasitasLiter: number;
  kapasitas?: number;
  kodePelanggan?: string;
  namaPelanggan?: string;
  owner: string;
  hargaPembelian: number;
  cicilanPerBulan: number;
  jumlahCicilanTotal: number;
  totalPembayaranCicilan: number;
  statusInvestasi: InvestmentStatus;
  kategoriSheet: string;
  statusUnit: UnitStatus;
  lokasiUnit: string;
  kondisiUnit: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  fotoSlots: string[]; // up to 4
  fotoLokasi?: string[]; // up to 2: Freezer di Lokasi, Tampak Depan Lokasi
  fotoUnitTransparent?: string; // Field lama opsional (kompatibilitas data tersimpan)
  fotoUnitOriginal?: string; // Foto utama unit freezer (terkompresi)
  fotoUnitActiveMode?: 'transparent' | 'original' | ''; // Field lama opsional
  fotoUnitBgRemoved?: boolean; // Field lama opsional
  fotoUnitUpdatedAt?: string; // Timestamp sinkronisasi foto unit
  priceList: UnitPriceTier[];
  maintenanceLogs: MaintenanceLog[];
  catatan: string;
}

export interface Customer extends BaseEntity {
  kodePelanggan: string;
  nik: string;
  nama: string;
  noHp: string;
  noWa: string;
  tempatLahir: string;
  tanggalLahir: string; // DD-MM-YYYY
  jenisKelamin: 'Laki-laki' | 'Perempuan' | '';
  alamatKtp: string;
  rtRw: string;
  kelurahanDesa: string;
  kecamatan: string;
  kabupatenKota: string;
  provinsi: string;
  agama: string;
  statusPerkawinan: string;
  pekerjaan: string;
  kewarganegaraan: string;
  berlakuHingga: string;
  lokasiPenggunaanDefault: string;
  lokasiPenggunaanLat?: number | null;
  lokasiPenggunaanLng?: number | null;
  lokasiPenggunaanMapsUrl?: string;
  namaUsaha: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  googleMapsUrl: string;
  fotoKtpDepan: string;
  fotoKtpBelakang: string;
  fotoPelanggan: string;
  fotoLokasiFreezer: string;
  fotoLokasiDepan: string;
  customerSignature?: string;
  catatan: string;
}

export interface ExtensionEntry {
  id: string;
  tanggalPerpanjangan: string;
  childTransactionId: string;
  childInvoiceNumber: string;
  durasiHariTambahan: number;
  tanggalJatuhTempoBaru: string;
  nominal: number;
  biayaLain?: number;
  catatanBiayaLain?: string;
  metodePembayaran?: string;
  buktiFoto?: string;
  catatan: string;
}

export interface OfficerAuditEntry {
  timestamp: string;
  previousName: string;
  newName: string;
  reason: string;
}

export interface Transaction extends BaseEntity {
  nomorInvoice: string;
  customerId: string;
  customerNama: string;
  customerNik: string;
  customerWa: string;
  lokasiPenggunaan: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  googleMapsUrl?: string;
  tanggalMulai: string; // YYYY-MM-DD
  tanggalAkhir: string; // YYYY-MM-DD
  tanggalJatuhTempo: string; // YYYY-MM-DD
  durasiHari: number;
  subtotalSewa: number;
  ongkir: number;
  deposit: number;
  biayaLain?: number;
  catatanBiayaLain?: string;
  diskon: number;
  totalTagihan: number;
  totalDibayar: number;
  sisaTagihan: number;
  statusPembayaran: PaymentStatus;
  statusPenyewaan: RentalStatus;
  namaPetugas: string;
  metodePembayaran: string;
  parentTransactionId: string;
  isExtension: boolean;
  extensionHistory: ExtensionEntry[];
  officerAuditLogs: OfficerAuditEntry[];
  fotoSerahTerima?: string;
  fotoUnitFreezer?: string;
  fotoDepanLokasi?: string;
  quotationId?: string;
  nomorQuotation?: string;
  catatan: string;
}

export interface TransactionUnitItem extends BaseEntity {
  transactionId: string;
  unitId: string;
  kodeUnit: string;
  namaUnit: string;
  programSewa: RentalProgram;
  periodeHakMilikBulan: number;
  pembayaranKe: number;
  statusHakMilik: 'Berjalan' | 'Lunas / Hak Milik' | 'Selesai' | '';
  durasiHari: number;
  hargaSewa: number;
  dibayarAlokasi: number;
  catatan: string;
}

export interface PaymentProof extends BaseEntity {
  transactionId: string;
  customerId: string;
  tanggalBayar: string;
  nominal: number;
  nonUnitAlokasi?: number;
  metode: string;
  buktiFoto: string;
  catatan: string;
}

export interface UnitPaymentAllocation extends BaseEntity {
  paymentProofId: string;
  transactionId: string;
  transactionUnitItemId: string;
  unitId: string;
  kodeUnit: string;
  nominalAlokasi: number;
  pembayaranKeSnapshot: number;
}

export interface TransactionSignature extends BaseEntity {
  transactionId: string;
  customerSignature: string;
  officerSignature: string;
  ownerSignatureSnapshot: string;
  customerName: string;
  officerName: string;
  ownerName: string;
  signedAt: string;
}

export interface FreezerReturn extends BaseEntity {
  nomorDokumen: string;
  transactionId: string;
  nomorInvoice: string;
  customerId: string;
  customerNama: string;
  unitId: string;
  kodeUnit: string;
  namaUnit: string;
  tanggalPengembalian: string;
  kondisiKembali: ReturnCondition;
  statusUnitBaru: 'Tersedia' | 'Maintenance' | 'Hilang' | 'Dalam Perbaikan';
  catatanKondisi: string;
  fotoSlots: string[]; // up to 4
  customerSignature: string;
  officerSignature: string;
  namaPetugas: string;
}

export interface QuotationUnitItem {
  id: string;
  unitId?: string;
  kodeUnit?: string;
  jenisUnit: string;
  merek: string;
  tipeModel: string;
  kapasitasLiter: number;
  jumlahUnit: number;
  durasiHari: number;
  hargaSewaPerUnit: number;
  diskonItem: number;
  subtotal: number;
  manualSubtotalOverride?: boolean;
  catatanItem?: string;
}

export interface Quotation extends BaseEntity {
  nomorQuotation: string;
  tanggalQuotation: string; // YYYY-MM-DD
  masaBerlakuHari: number;
  berlakuHingga: string; // YYYY-MM-DD
  status: QuotationStatus;
  customerId: string;
  namaPerusahaan: string;
  namaPic: string;
  noWa: string;
  alamatPelanggan: string;
  items: QuotationUnitItem[];
  subtotalUnit: number;
  totalDiskonItem: number;
  biayaPengiriman: number;
  biayaInstalasi: number;
  biayaTambahanLain: number;
  diskonKeseluruhan: number;
  catatanBiaya: string;
  totalDiskon: number;
  totalBiayaTambahan: number;
  grandTotal: number;
  manualGrandTotalOverride?: boolean;
  ketentuanPembayaran: string;
  ketentuanPengiriman: string;
  ketentuanPenggunaan: string;
  ketentuanPerawatan: string;
  ketentuanMasaBerlaku: string;
  ketentuanLain: string;
  convertedTransactionId?: string;
  convertedInvoiceNumber?: string;
  convertedAt?: string;
  namaSales?: string;
  catatan?: string;
}

export interface PhotoMetadata extends BaseEntity {
  entityType: string;
  entityId: string;
  slotName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

export interface BankAccountInfo {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

export type FactoryResetScope =
  | 'settings'
  | 'transactions'
  | 'customers'
  | 'units'
  | 'customers_units'
  | 'all';

export interface CompanySettings extends BaseEntity {
  companyName: string;
  companyTagline: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyLogo: string;
  ownerName: string;
  ownerTitle: string;
  ownerSignature: string;
  officerName: string;
  officerSignature: string;
  ownerSigWidth: number;
  ownerSigHeight: number;
  ownerSigOffsetX: number;
  ownerSigOffsetY: number;
  themePreset: 'blue-ocean' | 'emerald-mint' | 'slate-graphite' | 'royal-indigo';
  fontFamily: 'Plus Jakarta Sans' | 'System Sans';
  customBgColor: string;
  contractClauses: string[];
  pdfTemplate: {
    headerTitle: string;
    contractTitle?: string;
    footerNote: string;
    paperSize: 'A4';
    marginMm: number;
    marginPreset?: 'narrow' | 'standard' | 'wide' | 'custom';
    marginTopMm?: number;
    marginBottomMm?: number;
    marginLeftMm?: number;
    marginRightMm?: number;
    fontFamily?: 'helvetica' | 'times' | 'courier';
    fontSizePt: number;
    textColor?: string;
    mutedTextColor?: string;
    headerBgColor?: string;
    headerTextColor?: string;
    headerBackgroundImage?: string;
    headerBackgroundOpacity?: number;
    accentColor?: string;
    showLogo: boolean;
    showQris: boolean;
    backgroundColor?: string;
    backgroundImage?: string;
    backgroundOpacity?: number;
    backgroundFit?: 'cover' | 'watermark';
  };
  paymentMethods: {
    banks: BankAccountInfo[];
    qrisEnabled: boolean;
    qrisImage: string;
    cashEnabled: boolean;
  };
  notifications: {
    enabled: boolean;
    remindDaysBefore: number;
    remindOnDueDate: boolean;
    remindOverdue: boolean;
  };
  photoCompression: {
    maxDimensionPx: number;
    quality: number;
  };
}

export interface MigrationState extends BaseEntity {
  schemaVersion: number;
  lastMigratedAt: string;
  status: string;
}

export interface BackupMetadata extends BaseEntity {
  fileName: string;
  format: 'json' | 'zip';
  sha256: string;
  recordCount: number;
  sizeBytes: number;
}

export interface BackupAuditLog extends BaseEntity {
  action: string;
  detail: string;
  checksum: string;
  status: 'SUCCESS' | 'WARNING' | 'FAILED';
}

export type DraftType = 'unit' | 'customer' | 'transaction' | 'return' | 'location' | 'quotation';

export interface FormDraft {
  id: string;
  type: DraftType;
  title: string;
  subtitle: string;
  payload: Record<string, unknown>;
  updatedAt: string;
}

export interface SyncQueueItem {
  id: string;
  collectionName: CollectionName;
  docId: string;
  action: 'upsert' | 'delete';
  payload?: Record<string, unknown>;
  createdAt: string;
}

export interface KtpOcrField {
  value: string;
  confidence: number;
}

export interface KtpOcrResult {
  isValidKtp: boolean;
  nik: KtpOcrField;
  nama: KtpOcrField;
  tempatLahir: KtpOcrField;
  tanggalLahir: KtpOcrField;
  jenisKelamin: KtpOcrField;
  alamat: KtpOcrField;
  rtRw: KtpOcrField;
  kelurahanDesa: KtpOcrField;
  kecamatan: KtpOcrField;
  kabupatenKota: KtpOcrField;
  provinsi: KtpOcrField;
  agama: KtpOcrField;
  statusPerkawinan: KtpOcrField;
  pekerjaan: KtpOcrField;
  kewarganegaraan: KtpOcrField;
  berlakuHingga: KtpOcrField;
}

export type MainTab =
  | 'dashboard'
  | 'units'
  | 'customers'
  | 'quotations'
  | 'transactions'
  | 'reports'
  | 'settings'
  | 'locations'
  | 'returns';

export interface AppDataState {
  customers: Customer[];
  freezer_units: FreezerUnit[];
  transactions: Transaction[];
  transaction_unit_items: TransactionUnitItem[];
  payment_proofs: PaymentProof[];
  unit_payment_allocations: UnitPaymentAllocation[];
  transaction_signatures: TransactionSignature[];
  freezer_returns: FreezerReturn[];
  quotations: Quotation[];
  photo_metadata: PhotoMetadata[];
  company_settings: CompanySettings[];
  migration_state: MigrationState[];
  backup_metadata: BackupMetadata[];
  backup_audit_logs: BackupAuditLog[];
}
