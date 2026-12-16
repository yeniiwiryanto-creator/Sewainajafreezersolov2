import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Crosshair,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MapPin,
  PenTool,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Share2,
  Trash2,
  Wallet,
  Wrench,
  X,
  History,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { auth } from '../firebase';
import {
  HAK_MILIK_PERIODS,
  PAYMENT_STATUSES,
  RENTAL_STATUSES,
  type Customer,
  type FreezerReturn,
  type PaymentStatus,
  type Quotation,
  type RentalProgram,
  type RentalStatus,
  type Transaction,
  type TransactionSignature,
  type TransactionUnitItem,
} from '../types';
import {
  addDaysIso,
  buildGoogleMapsUrl,
  buildWhatsAppLink,
  formatDateId,
  formatRupiah,
  generateCustomerCode,
  generateId,
  generateInvoiceCode,
  generateReturnCode,
  normalizeIndonesianPhone,
  toUpperText,
  todayIsoDate,
} from '../utils/format';
import {
  calculateTransactionTotal,
  computePaymentModalState,
  getCappedPaymentHistory,
} from '../utils/financials';
import { buildTransactionWhatsAppMessage } from '../utils/transactionWhatsApp';
import {
  buildActiveRentalMapPoints,
  buildUnitUpdateAfterTxChange,
  getTransactionDateRange,
  getUnitAvailabilityForRange,
  NON_RENTABLE_UNIT_STATUSES,
  resolveEffectiveRentalStatus,
  resolveUnitStatusFromTransactions,
} from '../utils/unitBookingStatus';
import {
  generateContractPdf,
  generateContractPdfPreview,
  generateInvoicePdf,
  generateInvoicePdfPreview,
  generateReturnPdf,
  generateReturnPdfPreview,
} from '../utils/pdfGenerator';
import { SignaturePad } from '../components/SignaturePad';
import { PhotoUploader } from '../components/PhotoUploader';
import { PdfPreviewModal, type PdfPreviewDoc } from '../components/PdfPreviewModal';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import {
  createPdfBlobUrl,
  printPdfBlobViaHiddenIframe,
  usePdfAutoOpenPreference,
} from '../utils/pdfAutoOpen';
import {
  prepareTransparentPdfSignatures,
  prepareTransparentReturnSignatures,
} from '../utils/signatureBgRemove';
import {
  SIMPLE_RETURN_OUTCOMES,
  buildUpdatedUnitAfterReturn,
  resolveTransactionRentalStatusAfterReturn,
  validateUnitReturnInput,
  type SimpleReturnCondition,
} from '../utils/unitReturn';
import {
  GoogleLocationsOverviewMap,
  GoogleMapPicker,
  geocodeAddressViaProxy,
  type OverviewMapPoint,
} from '../components/GoogleMapPicker';
import { DecimalInput, NominalInput } from '../components/NumericInput';
import { parseCleanIntegerInput } from '../utils/numericInput';

interface DraftUnitSelection {
  id: string;
  unitId: string;
  kodeUnit: string;
  namaUnit: string;
  programSewa: RentalProgram;
  periodeHakMilikBulan: number;
  pembayaranKe: number;
  durasiHari: number;
  hargaSewa: number;
}

export const TransactionsView: React.FC = () => {
  const {
    user,
    data,
    settings,
    upsertRecord,
    deleteRecord,
    navIntent,
    navigateWithIntent,
    clearNavIntent,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [showOverviewMap, setShowOverviewMap] = useState(false);
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [detailPinDraft, setDetailPinDraft] = useState<{
    lat: number;
    lng: number;
    googleMapsUrl: string;
    formattedAddress?: string;
  } | null>(null);
  const [savingDetailPin, setSavingDetailPin] = useState(false);

  // Create / Edit Transaction Modal State
  const [showForm, setShowForm] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [nomorInvoice, setNomorInvoice] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [lokasiPenggunaan, setLokasiPenggunaan] = useState('');
  const [txGpsLat, setTxGpsLat] = useState<number | null>(null);
  const [txGpsLng, setTxGpsLng] = useState<number | null>(null);
  const [txGoogleMapsUrl, setTxGoogleMapsUrl] = useState('');
  const [txGeoBusy, setTxGeoBusy] = useState(false);
  const [txPinStatus, setTxPinStatus] = useState('');
  const handledNavIntentRef = useRef<string | null>(null);
  const manualTxLocEditedRef = useRef(false);
  const manualEndDateEditedRef = useRef(false);
  const manualDueDateEditedRef = useRef(false);
  const [pendingCustomerLocConfirm, setPendingCustomerLocConfirm] = useState<{
    customerName: string;
    addr: string;
    lat: number | null;
    lng: number | null;
    mapsUrl: string;
    isDefaultUsageLoc: boolean;
  } | null>(null);
  const [pendingTxGeoConfirm, setPendingTxGeoConfirm] = useState<{
    lat: number;
    lng: number;
    googleMapsUrl: string;
  } | null>(null);
  const [txDocPhotos, setTxDocPhotos] = useState<string[]>(['', '', '']);
  const [tanggalMulai, setTanggalMulai] = useState(todayIsoDate());
  const [durasiHari, setDurasiHari] = useState(30);
  const [tanggalAkhir, setTanggalAkhir] = useState(addDaysIso(todayIsoDate(), 30));
  const [tanggalJatuhTempo, setTanggalJatuhTempo] = useState(addDaysIso(todayIsoDate(), 30));
  const [ongkir, setOngkir] = useState(0);
  const [deposit, setDeposit] = useState(0);
  const [biayaLain, setBiayaLain] = useState(0);
  const [catatanBiayaLain, setCatatanBiayaLain] = useState('');
  const [diskon, setDiskon] = useState(0);
  const [statusPenyewaan, setStatusPenyewaan] = useState<RentalStatus>('Dalam Penyewaan');
  const [metodePembayaran, setMetodePembayaran] = useState('Transfer Bank');
  const [catatan, setCatatan] = useState('');
  const [selectedUnits, setSelectedUnits] = useState<DraftUnitSelection[]>([]);
  const [sourceQuotationId, setSourceQuotationId] = useState('');
  const [sourceQuotationNumber, setSourceQuotationNumber] = useState('');
  const [conversionNotice, setConversionNotice] = useState('');
  const [pendingQuotationCustomer, setPendingQuotationCustomer] = useState<Quotation | null>(null);
  const [saving, setSaving] = useState(false);

  // Payment Allocation Modal
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [pendingOpenPaymentTxId, setPendingOpenPaymentTxId] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(todayIsoDate());
  const [payMethod, setPayMethod] = useState('Transfer Bank');
  const [payNote, setPayNote] = useState('');
  const [payProofPhoto, setPayProofPhoto] = useState<string[]>(['']);
  const [unitAllocations, setUnitAllocations] = useState<Record<string, number>>({});
  const [unitAllocationInputs, setUnitAllocationInputs] = useState<Record<string, string>>({});
  const [nonUnitAllocation, setNonUnitAllocation] = useState(0);
  const [nonUnitAllocationInput, setNonUnitAllocationInput] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  // Signature Modal
  const [showSigModal, setShowSigModal] = useState(false);
  const [sigCustomer, setSigCustomer] = useState('');

  // Extension Modal
  const [showExtModal, setShowExtModal] = useState(false);
  const [extDays, setExtDays] = useState(30);
  const [extNominal, setExtNominal] = useState(0);
  const [extBiayaLain, setExtBiayaLain] = useState(0);
  const [extBiayaLainNote, setExtBiayaLainNote] = useState('');
  const [extPayMethod, setExtPayMethod] = useState<'Transfer' | 'Cash' | 'QRIS'>('Transfer');
  const [extPayPhoto, setExtPayPhoto] = useState<string[]>(['']);
  const [extMarkPaid, setExtMarkPaid] = useState(true);
  const [extNote, setExtNote] = useState('');

  // Unit Return Modal ("Unit Kembali" inside Detail Transaksi)
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnUnitId, setReturnUnitId] = useState('');
  const [returnDate, setReturnDate] = useState(todayIsoDate());
  const [returnCondition, setReturnCondition] = useState<SimpleReturnCondition>('Baik');
  const [returnNote, setReturnNote] = useState('');
  const [returnOfficerName, setReturnOfficerName] = useState('');
  const [returnPhotos, setReturnPhotos] = useState<string[]>(['', '', '', '']);
  const [returnCustomerSig, setReturnCustomerSig] = useState('');
  const [savingReturn, setSavingReturn] = useState(false);

  // PDF Preview & Download Progress
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<PdfPreviewDoc | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState<'invoice' | 'contract' | 'print' | null>(null);
  const [autoOpenPdf, setAutoOpenPdf] = usePdfAutoOpenPreference();
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);
  const [deletingTxLoading, setDeletingTxLoading] = useState(false);

  const selectedTx = useMemo(
    () => data.transactions.find((t) => t.id === selectedTxId) || null,
    [data.transactions, selectedTxId]
  );

  const selectedTxItems = useMemo(
    () => (selectedTx ? data.transaction_unit_items.filter((i) => i.transactionId === selectedTx.id) : []),
    [data.transaction_unit_items, selectedTx]
  );

  const selectedTxPayments = useMemo(
    () => (selectedTx ? getCappedPaymentHistory([selectedTx], data.payment_proofs) : []),
    [data.payment_proofs, selectedTx]
  );

  const selectedTxSig = useMemo(
    () => (selectedTx ? data.transaction_signatures.find((s) => s.transactionId === selectedTx.id) : undefined),
    [data.transaction_signatures, selectedTx]
  );

  const selectedTxReturns = useMemo(
    () =>
      selectedTx
        ? data.freezer_returns
            .filter((r) => r.transactionId === selectedTx.id)
            .sort((a, b) => (b.clientCreatedAt || '').localeCompare(a.clientCreatedAt || ''))
        : [],
    [data.freezer_returns, selectedTx]
  );

  const returnedUnitIdSet = useMemo(
    () => new Set(selectedTxReturns.map((r) => r.unitId)),
    [selectedTxReturns]
  );

  const unreturnedTxItems = useMemo(
    () => selectedTxItems.filter((it) => !returnedUnitIdSet.has(it.unitId)),
    [selectedTxItems, returnedUnitIdSet]
  );

  // Date-aware availability: units remain available for dates outside existing bookings,
  // while blocking overlapping reservations and non-rentable (Maintenance/Rusak/Hilang) units.
  const availableUnitEntries = useMemo(() => {
    const reqStart = tanggalMulai || todayIsoDate();
    const reqEnd = tanggalAkhir || tanggalJatuhTempo || reqStart;
    return data.freezer_units
      .map((unit) => ({
        unit,
        availability: getUnitAvailabilityForRange({
          unit,
          reqStart,
          reqEnd,
          transactions: data.transactions,
          items: data.transaction_unit_items,
          returns: data.freezer_returns,
          excludeTransactionId: editingTxId || undefined,
        }),
      }))
      .filter((entry) => entry.availability.available);
  }, [
    data.freezer_units,
    data.transactions,
    data.transaction_unit_items,
    data.freezer_returns,
    tanggalMulai,
    tanggalAkhir,
    tanggalJatuhTempo,
    editingTxId,
  ]);

  const availableUnits = useMemo(
    () => availableUnitEntries.map((entry) => entry.unit),
    [availableUnitEntries]
  );

  const resetForm = (prefillCustomerId = '') => {
    const start = todayIsoDate();
    const cust = data.customers.find((c) => c.id === prefillCustomerId);
    manualTxLocEditedRef.current = false;
    manualEndDateEditedRef.current = false;
    manualDueDateEditedRef.current = false;
    setPendingCustomerLocConfirm(null);
    setPendingTxGeoConfirm(null);
    setEditingTxId(null);
    setNomorInvoice(generateInvoiceCode(data.transactions.map((t) => t.nomorInvoice)));
    setCustomerId(prefillCustomerId);
    const defaultLat = cust?.lokasiPenggunaanLat ?? cust?.gpsLat ?? null;
    const defaultLng = cust?.lokasiPenggunaanLng ?? cust?.gpsLng ?? null;
    const defaultMapsUrl =
      cust?.lokasiPenggunaanMapsUrl ||
      cust?.googleMapsUrl ||
      buildGoogleMapsUrl(defaultLat, defaultLng);
    const initialAddr = (cust?.lokasiPenggunaanDefault || cust?.alamatKtp || '').trim();
    setLokasiPenggunaan(initialAddr);
    setTxGpsLat(defaultLat);
    setTxGpsLng(defaultLng);
    setTxGoogleMapsUrl(defaultMapsUrl);
    setTxPinStatus(
      defaultLat != null
        ? cust?.lokasiPenggunaanLat != null
          ? 'Titik awal dari Lokasi Penggunaan Freezer Default pelanggan. Geser pin jika perlu penyesuaian.'
          : 'Titik awal dari data pelanggan. Geser pin jika lokasi pemasangan berbeda.'
        : ''
    );
    setTxDocPhotos(['', '', '']);
    setTanggalMulai(start);
    setDurasiHari(30);
    setTanggalAkhir(addDaysIso(start, 30));
    setTanggalJatuhTempo(addDaysIso(start, 30));
    setOngkir(0);
    setDeposit(0);
    setBiayaLain(0);
    setCatatanBiayaLain('');
    setDiskon(0);
    setStatusPenyewaan('Dalam Penyewaan');
    setMetodePembayaran('Transfer Bank');
    setCatatan('');
    setSelectedUnits([]);
    setSourceQuotationId('');
    setSourceQuotationNumber('');
    setConversionNotice('');
    setPendingQuotationCustomer(null);
  };

  const prefillFromQuotation = (quotation: Quotation) => {
    const start = todayIsoDate();
    const normWa = normalizeIndonesianPhone(quotation.noWa || '');
    const matchedCustomer =
      (quotation.customerId
        ? data.customers.find((c) => c.id === quotation.customerId)
        : undefined) ||
      (normWa
        ? data.customers.find(
            (c) =>
              normalizeIndonesianPhone(c.noWa || '') === normWa ||
              normalizeIndonesianPhone(c.noHp || '') === normWa
          )
        : undefined) ||
      data.customers.find(
        (c) =>
          (quotation.namaPic && toUpperText(c.nama) === toUpperText(quotation.namaPic)) ||
          (quotation.namaPerusahaan &&
            toUpperText(c.namaUsaha) === toUpperText(quotation.namaPerusahaan))
      );

    resetForm(matchedCustomer?.id || '');
    setSourceQuotationId(quotation.id);
    setSourceQuotationNumber(quotation.nomorQuotation);
    setPendingQuotationCustomer(matchedCustomer ? null : quotation);

    const primaryDuration =
      quotation.items.find((it) => Number(it.durasiHari) > 0)?.durasiHari || 30;
    setTanggalMulai(start);
    setDurasiHari(primaryDuration);
    setTanggalAkhir(addDaysIso(start, primaryDuration));
    setTanggalJatuhTempo(addDaysIso(start, primaryDuration));

    const resolvedAddress =
      (quotation.alamatPelanggan || '').trim() ||
      (matchedCustomer?.lokasiPenggunaanDefault || matchedCustomer?.alamatKtp || '').trim();
    if (resolvedAddress) {
      setLokasiPenggunaan(resolvedAddress);
      manualTxLocEditedRef.current = true;
    }

    // Match available physical units without creating duplicate units
    const usedUnitIds = new Set<string>();
    const prefilledUnits: DraftUnitSelection[] = [];
    let requestedCount = 0;

    const pickNextAvailableUnit = (
      preferId?: string,
      jenis?: string,
      merek?: string,
      kapasitas?: number
    ) => {
      if (preferId && !usedUnitIds.has(preferId)) {
        const exact = availableUnits.find((u) => u.id === preferId);
        if (exact) return exact;
      }
      const candidates = availableUnits.filter((u) => !usedUnitIds.has(u.id));
      const sameKindBrandCap = candidates.find(
        (u) =>
          (!jenis || toUpperText(u.jenisUnit) === toUpperText(jenis)) &&
          (!merek || toUpperText(u.merek) === toUpperText(merek)) &&
          (!kapasitas || Number(u.kapasitasLiter || u.kapasitas || 0) === Number(kapasitas))
      );
      if (sameKindBrandCap) return sameKindBrandCap;
      const sameKind = candidates.find(
        (u) => !jenis || toUpperText(u.jenisUnit) === toUpperText(jenis)
      );
      return sameKind || null;
    };

    for (const qItem of quotation.items || []) {
      const qty = Math.max(1, Number(qItem.jumlahUnit) || 1);
      requestedCount += qty;
      const itemDur = Math.max(1, Number(qItem.durasiHari) || primaryDuration);
      const perUnitRate = Math.max(0, Number(qItem.hargaSewaPerUnit) || 0);

      for (let i = 0; i < qty; i += 1) {
        const match = pickNextAvailableUnit(
          i === 0 ? qItem.unitId : undefined,
          qItem.jenisUnit,
          qItem.merek,
          qItem.kapasitasLiter
        );
        if (match) {
          usedUnitIds.add(match.id);
          prefilledUnits.push({
            id: generateId('item'),
            unitId: match.id,
            kodeUnit: match.kodeUnit,
            namaUnit: match.namaUnit,
            programSewa: 'Sewa Reguler',
            periodeHakMilikBulan: 12,
            pembayaranKe: 1,
            durasiHari: itemDur,
            hargaSewa: perUnitRate,
          });
        }
      }
    }

    setSelectedUnits(prefilledUnits);
    setOngkir(Number(quotation.biayaPengiriman || 0));
    const combinedBiayaLain =
      Number(quotation.biayaInstalasi || 0) + Number(quotation.biayaTambahanLain || 0);
    setBiayaLain(combinedBiayaLain);
    const biayaNotes: string[] = [];
    if (Number(quotation.biayaInstalasi || 0) > 0) {
      biayaNotes.push(`INSTALASI ${formatRupiah(quotation.biayaInstalasi)}`);
    }
    if (Number(quotation.biayaTambahanLain || 0) > 0) {
      biayaNotes.push(`BIAYA LAIN ${formatRupiah(quotation.biayaTambahanLain)}`);
    }
    if (quotation.catatanBiaya) {
      biayaNotes.push(quotation.catatanBiaya);
    }
    setCatatanBiayaLain(biayaNotes.join(' · '));
    setDiskon(Number(quotation.totalDiskon || 0));
    setCatatan(`KONVERSI DARI QUOTATION ${quotation.nomorQuotation}`);

    const noticeParts: string[] = [
      `Data diisi otomatis dari Quotation ${quotation.nomorQuotation}. Anda tetap dapat mengedit seluruh kolom sebelum menyimpan.`,
    ];
    if (!matchedCustomer) {
      noticeParts.push(
        `Pelanggan "${quotation.namaPerusahaan || quotation.namaPic}" belum terdaftar — pilih pelanggan yang sesuai atau simpan dari data quotation di bawah.`
      );
    }
    if (prefilledUnits.length < requestedCount) {
      noticeParts.push(
        `Ditemukan ${prefilledUnits.length} dari ${requestedCount} unit berstatus "Tersedia" yang cocok — silakan pilih unit tambahan secara manual bila diperlukan.`
      );
    }
    setConversionNotice(noticeParts.join(' '));
    setShowForm(true);
  };

  // Handle Navigation Intents (guarded against snapshot re-runs)
  useEffect(() => {
    if (!navIntent || navIntent.tab !== 'transactions') return;
    const intentKey = `${navIntent.tab}:${navIntent.entityId || ''}:${navIntent.action || ''}`;
    if (handledNavIntentRef.current === intentKey) return;
    handledNavIntentRef.current = intentKey;
    if (navIntent.action === 'convert-quotation' && navIntent.entityId) {
      const targetQuotation = data.quotations.find((q) => q.id === navIntent.entityId);
      if (targetQuotation) {
        prefillFromQuotation(targetQuotation);
      } else {
        notify('Quotation yang akan dikonversi tidak ditemukan.', 'warning');
      }
    } else if (navIntent.action?.startsWith('new-for-customer:')) {
      const cId = navIntent.action.replace('new-for-customer:', '');
      resetForm(cId);
      setShowForm(true);
    } else if (navIntent.entityId) {
      setSelectedTxId(navIntent.entityId);
      if (navIntent.action === 'open-payment') {
        setPendingOpenPaymentTxId(navIntent.entityId);
      }
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent, data.quotations]);

  const subtotalSewa = useMemo(
    () => selectedUnits.reduce((sum, u) => sum + Number(u.hargaSewa || 0), 0),
    [selectedUnits]
  );

  const totalTagihan = calculateTransactionTotal({
    subtotalSewa,
    ongkir,
    deposit,
    biayaLain,
    diskon,
  });

  const handleAddUnitToTx = (unitId: string) => {
    if (!unitId) return;
    if (selectedUnits.some((s) => s.unitId === unitId)) {
      notify('Unit ini sudah ada dalam daftar transaksi.', 'warning');
      return;
    }
    const unit = availableUnits.find((u) => u.id === unitId);
    if (!unit) {
      notify('Unit tidak tersedia pada tanggal pemesanan yang dipilih.', 'error');
      return;
    }
    const targetDays = Number(durasiHari) > 0 ? Number(durasiHari) : 30;
    const matchedTier =
      unit.priceList?.find((p) => p.programSewa === 'Sewa Reguler' && p.durasiHari === targetDays) ||
      unit.priceList?.[0];

    setSelectedUnits((prev) => [
      ...prev,
      {
        id: generateId('item'),
        unitId: unit.id,
        kodeUnit: unit.kodeUnit,
        namaUnit: unit.namaUnit,
        programSewa: 'Sewa Reguler',
        periodeHakMilikBulan: 12,
        pembayaranKe: 1,
        durasiHari: targetDays,
        hargaSewa: matchedTier?.harga ?? 0,
      },
    ]);
  };

  const openEditTx = (tx: Transaction) => {
    const items = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
    const existingAddr = (tx.lokasiPenggunaan || '').trim();
    manualTxLocEditedRef.current = Boolean(existingAddr || tx.gpsLat != null || tx.gpsLng != null);
    manualEndDateEditedRef.current = true;
    manualDueDateEditedRef.current = true;
    setPendingCustomerLocConfirm(null);
    setPendingTxGeoConfirm(null);
    setEditingTxId(tx.id);
    setNomorInvoice(tx.nomorInvoice);
    setCustomerId(tx.customerId);
    setLokasiPenggunaan(existingAddr);
    setTxGpsLat(tx.gpsLat ?? null);
    setTxGpsLng(tx.gpsLng ?? null);
    setTxGoogleMapsUrl(tx.googleMapsUrl || buildGoogleMapsUrl(tx.gpsLat, tx.gpsLng));
    setTxPinStatus('');
    setTxDocPhotos([tx.fotoSerahTerima || '', tx.fotoUnitFreezer || '', tx.fotoDepanLokasi || '']);
    setTanggalMulai(tx.tanggalMulai);
    setDurasiHari(tx.durasiHari);
    setTanggalAkhir(tx.tanggalAkhir);
    setTanggalJatuhTempo(tx.tanggalJatuhTempo);
    setOngkir(tx.ongkir);
    setDeposit(tx.deposit);
    setBiayaLain(tx.biayaLain || 0);
    setCatatanBiayaLain(tx.catatanBiayaLain || '');
    setDiskon(tx.diskon);
    setStatusPenyewaan(tx.statusPenyewaan);
    setMetodePembayaran(tx.metodePembayaran || 'Transfer Bank');
    setCatatan(tx.catatan || '');
    setSourceQuotationId(tx.quotationId || '');
    setSourceQuotationNumber(tx.nomorQuotation || '');
    setConversionNotice('');
    setPendingQuotationCustomer(null);
    setSelectedUnits(
      items.map((i) => ({
        id: i.id,
        unitId: i.unitId,
        kodeUnit: i.kodeUnit,
        namaUnit: i.namaUnit,
        programSewa: i.programSewa,
        periodeHakMilikBulan: i.periodeHakMilikBulan || 12,
        pembayaranKe: i.pembayaranKe || 1,
        durasiHari: i.durasiHari || tx.durasiHari,
        hargaSewa: i.hargaSewa,
      }))
    );
    setShowForm(true);
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const customer = data.customers.find((c) => c.id === customerId);
    if (!customer) {
      notify('Pilih pelanggan terlebih dahulu.', 'error');
      return;
    }
    if (selectedUnits.length === 0) {
      notify('Pilih minimal 1 unit freezer yang tersedia untuk tanggal sewa ini.', 'error');
      return;
    }

    // Re-validate date overlap for every selected unit before saving
    if (statusPenyewaan === 'Booking' || statusPenyewaan === 'Dalam Penyewaan') {
      const reqStart = tanggalMulai || todayIsoDate();
      const reqEnd = tanggalAkhir || tanggalJatuhTempo || reqStart;
      for (const sel of selectedUnits) {
        const unitDoc = data.freezer_units.find((u) => u.id === sel.unitId);
        if (!unitDoc) continue;
        const check = getUnitAvailabilityForRange({
          unit: unitDoc,
          reqStart,
          reqEnd,
          transactions: data.transactions,
          items: data.transaction_unit_items,
          returns: data.freezer_returns,
          excludeTransactionId: editingTxId || undefined,
        });
        if (!check.available) {
          if (check.conflictTx) {
            const range = getTransactionDateRange(check.conflictTx);
            notify(
              `Unit ${unitDoc.kodeUnit} sudah dipesan/disewa pada ${formatDateId(range.start)} s.d. ${formatDateId(range.end)} (${check.conflictTx.nomorInvoice}). Pilih tanggal di luar jadwal tersebut.`,
              'error'
            );
          } else {
            notify(
              `Unit ${unitDoc.kodeUnit} tidak dapat disewakan karena statusnya "${check.reason || unitDoc.statusUnit}".`,
              'error'
            );
          }
          return;
        }
      }
    }

    setSaving(true);
    try {
      const existingTx = editingTxId ? data.transactions.find((t) => t.id === editingTxId) : undefined;
      const txId = existingTx?.id || generateId('tx');
      const alreadyPaid = Math.min(totalTagihan, Math.max(0, Number(existingTx?.totalDibayar) || 0));
      const sisa = Math.max(0, totalTagihan - alreadyPaid);
      const paymentStatus: PaymentStatus =
        sisa === 0 && totalTagihan > 0
          ? 'Lunas'
          : alreadyPaid > 0
            ? 'Dibayar Sebagian'
            : 'Belum Bayar';

      const todayIso = todayIsoDate();
      const effectiveStatusPenyewaan = resolveEffectiveRentalStatus(
        {
          statusPenyewaan,
          totalDibayar: alreadyPaid,
          statusPembayaran: paymentStatus,
          tanggalMulai,
          tanggalAkhir,
          tanggalJatuhTempo,
        },
        todayIso
      );

      const officerLogs = [...(existingTx?.officerAuditLogs || [])];
      const resolvedOfficerName =
        settings.officerName?.trim() || existingTx?.namaPetugas || user.displayName || 'Petugas';

      const resolvedLat = txGpsLat ?? customer.gpsLat ?? null;
      const resolvedLng = txGpsLng ?? customer.gpsLng ?? null;
      const resolvedMapsUrl =
        txGoogleMapsUrl || buildGoogleMapsUrl(resolvedLat, resolvedLng) || customer.googleMapsUrl || '';

      const txRecord: Transaction = {
        id: txId,
        userId: user.uid,
        nomorInvoice: (
          existingTx?.nomorInvoice ||
          nomorInvoice ||
          generateInvoiceCode(data.transactions.map((t) => t.nomorInvoice))
        ).trim(),
        customerId: customer.id,
        customerNama: toUpperText(customer.nama),
        customerNik: customer.nik,
        customerWa: customer.noWa || customer.noHp,
        lokasiPenggunaan:
          toUpperText(lokasiPenggunaan) ||
          toUpperText(customer.lokasiPenggunaanDefault) ||
          toUpperText(customer.alamatKtp),
        gpsLat: resolvedLat,
        gpsLng: resolvedLng,
        googleMapsUrl: resolvedMapsUrl,
        fotoSerahTerima: txDocPhotos[0] || '',
        fotoUnitFreezer: txDocPhotos[1] || '',
        fotoDepanLokasi: txDocPhotos[2] || '',
        tanggalMulai,
        tanggalAkhir,
        tanggalJatuhTempo,
        durasiHari: Number(durasiHari) || 30,
        subtotalSewa,
        ongkir: Number(ongkir) || 0,
        deposit: Number(deposit) || 0,
        biayaLain: Number(biayaLain) || 0,
        catatanBiayaLain: toUpperText(catatanBiayaLain),
        diskon: Number(diskon) || 0,
        totalTagihan,
        totalDibayar: alreadyPaid,
        sisaTagihan: sisa,
        statusPembayaran: paymentStatus,
        statusPenyewaan: effectiveStatusPenyewaan,
        namaPetugas: toUpperText(resolvedOfficerName),
        metodePembayaran,
        parentTransactionId: existingTx?.parentTransactionId || '',
        isExtension: existingTx?.isExtension || false,
        extensionHistory: existingTx?.extensionHistory || [],
        officerAuditLogs: officerLogs,
        quotationId: existingTx?.quotationId || sourceQuotationId || '',
        nomorQuotation: existingTx?.nomorQuotation || sourceQuotationNumber || '',
        catatan: toUpperText(catatan),
      };

      await upsertRecord('transactions', txRecord);

      // Integrasi otomatis TTD digital pelanggan ke transaksi bila sudah tersimpan di biodata pelanggan
      const existingSig = data.transaction_signatures.find((s) => s.transactionId === txId);
      if (customer.customerSignature && !existingSig?.customerSignature) {
        await upsertRecord('transaction_signatures', {
          id: existingSig?.id || `sig_${txId}`,
          userId: user.uid,
          transactionId: txId,
          customerSignature: customer.customerSignature,
          officerSignature: settings.officerSignature || existingSig?.officerSignature || '',
          ownerSignatureSnapshot: settings.ownerSignature || '',
          customerName: toUpperText(customer.nama),
          officerName: toUpperText(resolvedOfficerName),
          ownerName: toUpperText(settings.ownerName),
          signedAt: existingSig?.signedAt || new Date().toISOString(),
        });
      }

      // Save each TransactionUnitItem and compute date-aware FreezerUnit status
      const savedUnitItems: TransactionUnitItem[] = [];
      for (const item of selectedUnits) {
        const existingItem = data.transaction_unit_items.find((i) => i.id === item.id);
        const unitItem: TransactionUnitItem = {
          id: item.id,
          userId: user.uid,
          transactionId: txId,
          unitId: item.unitId,
          kodeUnit: toUpperText(item.kodeUnit),
          namaUnit: toUpperText(item.namaUnit),
          programSewa: item.programSewa,
          periodeHakMilikBulan: item.programSewa === 'Sewa Hak Milik' ? item.periodeHakMilikBulan : 0,
          pembayaranKe:
            item.programSewa === 'Sewa Hak Milik' ? Math.max(1, Number(item.pembayaranKe) || 1) : 0,
          statusHakMilik:
            item.programSewa === 'Sewa Hak Milik'
              ? Math.max(1, Number(item.pembayaranKe) || 1) >= item.periodeHakMilikBulan
                ? 'Lunas / Hak Milik'
                : 'Berjalan'
              : '',
          durasiHari: item.durasiHari > 0 ? item.durasiHari : Number(durasiHari) || 30,
          hargaSewa: Number(item.hargaSewa) || 0,
          dibayarAlokasi: existingItem?.dibayarAlokasi || 0,
          catatan: '',
        };
        await upsertRecord('transaction_unit_items', unitItem);
        savedUnitItems.push(unitItem);
      }

      // Detect units removed during Edit Transaksi so their orphaned items are deleted
      // and their FreezerUnit status immediately returns to Tersedia (unless rented elsewhere today).
      const existingTxItems = existingTx
        ? data.transaction_unit_items.filter((i) => i.transactionId === txId)
        : [];
      const savedItemIdSet = new Set(savedUnitItems.map((i) => i.id));
      const removedItems = existingTxItems.filter((old) => !savedItemIdSet.has(old.id));
      for (const removed of removedItems) {
        await deleteRecord('transaction_unit_items', removed.id);
      }

      const projectedTransactions: Transaction[] = [
        ...data.transactions.filter((t) => t.id !== txId),
        txRecord,
      ];
      const projectedItems: TransactionUnitItem[] = [
        ...data.transaction_unit_items.filter((i) => i.transactionId !== txId),
        ...savedUnitItems,
      ];

      // Update ALL affected units: both currently selected units AND any units removed during Edit
      const affectedUnitIds = new Set<string>([
        ...savedUnitItems.map((i) => i.unitId),
        ...removedItems.map((i) => i.unitId),
      ]);

      for (const affectedUnitId of affectedUnitIds) {
        const unitDoc = data.freezer_units.find((u) => u.id === affectedUnitId);
        if (!unitDoc || NON_RENTABLE_UNIT_STATUSES.has(unitDoc.statusUnit)) continue;

        const isRemovedFromThisTx = !savedUnitItems.some((s) => s.unitId === affectedUnitId);
        const fallbackStatus =
          isRemovedFromThisTx ||
          effectiveStatusPenyewaan === 'Selesai' ||
          effectiveStatusPenyewaan === 'Dibatalkan'
            ? 'Tersedia'
            : unitDoc.statusUnit;

        const updatedUnit = buildUnitUpdateAfterTxChange({
          unit: unitDoc,
          remainingTransactions: projectedTransactions,
          remainingItems: projectedItems,
          returns: data.freezer_returns,
          referenceDate: todayIso,
          fallbackIfNoOpenTx: fallbackStatus,
        });

        await upsertRecord('freezer_units', updatedUnit);
      }

      // Preserve source Quotation archive with bidirectional link to created Transaction
      if (!existingTx && sourceQuotationId) {
        const srcQuotation = data.quotations.find((q) => q.id === sourceQuotationId);
        if (srcQuotation) {
          await upsertRecord('quotations', {
            ...srcQuotation,
            customerId: srcQuotation.customerId || customer.id,
            convertedTransactionId: txId,
            convertedInvoiceNumber: txRecord.nomorInvoice,
            convertedAt: new Date().toISOString(),
          });
        }
      }

      setShowForm(false);
      setSourceQuotationId('');
      setSourceQuotationNumber('');
      setConversionNotice('');
      setPendingQuotationCustomer(null);
      setSelectedTxId(txId);
      notify(
        existingTx
          ? 'Transaksi sewa berhasil diperbarui.'
          : sourceQuotationNumber
            ? `Quotation ${sourceQuotationNumber} berhasil dikonversi menjadi Transaksi ${txRecord.nomorInvoice}.`
            : `Transaksi ${txRecord.nomorInvoice} berhasil dibuat.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const parseNominalInput = (raw: string): { display: string; value: number } =>
    parseCleanIntegerInput(raw);

  // Open Payment Allocation Modal
  const openPaymentAllocation = () => {
    if (!selectedTx) return;
    if (selectedTx.statusPenyewaan === 'Dibatalkan') {
      notify('Transaksi yang dibatalkan tidak dapat menerima pembayaran.', 'warning');
      return;
    }
    const payState = computePaymentModalState({
      transaction: selectedTx,
      items: selectedTxItems,
    });
    if (selectedTx.statusPembayaran === 'Lunas' || payState.remainingBill <= 0) {
      notify('Transaksi ini sudah Lunas. Pembayaran tidak dapat dicatat melebihi tagihan Lunas.', 'info');
      return;
    }

    const initMap: Record<string, number> = {};
    const initInputMap: Record<string, string> = {};
    for (const it of selectedTxItems) {
      const suggested = payState.suggestedUnitAllocations[it.id] || 0;
      initMap[it.id] = suggested;
      initInputMap[it.id] = suggested > 0 ? String(suggested) : '';
    }
    setUnitAllocations(initMap);
    setUnitAllocationInputs(initInputMap);
    setNonUnitAllocation(payState.suggestedNonUnitAllocation);
    setNonUnitAllocationInput(
      payState.suggestedNonUnitAllocation > 0 ? String(payState.suggestedNonUnitAllocation) : ''
    );
    setPayDate(todayIsoDate());
    setPayMethod(selectedTx.metodePembayaran || 'Transfer Bank');
    setPayNote('');
    setPayProofPhoto(['']);
    setShowPaymentModal(true);
  };

  useEffect(() => {
    if (!pendingOpenPaymentTxId || !selectedTx || selectedTx.id !== pendingOpenPaymentTxId) return;
    setPendingOpenPaymentTxId(null);
    openPaymentAllocation();
  }, [pendingOpenPaymentTxId, selectedTx, selectedTxItems]);

  const handleSavePaymentAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTx || savingPayment) return;

    const currentUser = auth.currentUser;
    if (!user || !currentUser || currentUser.uid !== user.uid) {
      notify(
        'Sesi login Firebase belum siap atau tidak cocok. Silakan login ulang sebelum menyimpan pembayaran.',
        'error'
      );
      return;
    }

    const toSafeNum = (val: unknown): number => {
      if (typeof val === 'string') {
        const cleaned = val.replace(/[^\d.-]/g, '').replace(/^0+(?=\d)/, '');
        const parsed = Number(cleaned);
        return Number.isFinite(parsed) ? parsed : 0;
      }
      const n = Number(val);
      return Number.isFinite(n) ? n : 0;
    };

    const safeTotalTagihan = Math.max(0, toSafeNum(selectedTx.totalTagihan));
    const prevTotalDibayar = Math.max(0, toSafeNum(selectedTx.totalDibayar));
    const remainingBill = Math.max(0, safeTotalTagihan - prevTotalDibayar);

    if (selectedTx.statusPembayaran === 'Lunas' || remainingBill <= 0) {
      notify('Transaksi sudah berstatus Lunas. Pembayaran tidak dapat ditambahkan lagi.', 'warning');
      return;
    }

    const normalizedAllocations: Record<string, number> = {};
    for (const it of selectedTxItems) {
      const rawVal = unitAllocationInputs[it.id] ?? unitAllocations[it.id] ?? 0;
      normalizedAllocations[it.id] = Math.max(0, toSafeNum(rawVal));
    }
    const normalizedNonUnitAlloc = Math.max(
      0,
      toSafeNum(nonUnitAllocationInput !== '' ? nonUnitAllocationInput : nonUnitAllocation)
    );
    const totalUnitAlloc = Object.values(normalizedAllocations).reduce((sum, amt) => sum + amt, 0);
    const totalAlloc = totalUnitAlloc + normalizedNonUnitAlloc;
    if (totalAlloc <= 0) {
      notify('Masukkan nominal alokasi pembayaran minimal > Rp 0.', 'error');
      return;
    }
    if (totalAlloc > remainingBill) {
      notify(
        `Nominal pembayaran (${formatRupiah(totalAlloc)}) melebihi sisa tagihan (${formatRupiah(remainingBill)}). Pembayaran hanya dicatat maksimal sampai Lunas.`,
        'error'
      );
      return;
    }

    setSavingPayment(true);
    try {
      try {
        await currentUser.getIdToken(false);
      } catch (tokenErr) {
        const tokenMsg = tokenErr instanceof Error ? tokenErr.message : String(tokenErr);
        notify(`Sesi login Firebase telah kedaluwarsa (${tokenMsg}). Silakan login ulang.`, 'error');
        return;
      }

      const proofId = generateId('pay');
      const safeProofPhoto = typeof payProofPhoto[0] === 'string' ? payProofPhoto[0] : '';
      const safePayNote = toUpperText(payNote);
      await upsertRecord('payment_proofs', {
        id: proofId,
        userId: currentUser.uid,
        transactionId: selectedTx.id,
        customerId: selectedTx.customerId || '',
        tanggalBayar: payDate || todayIsoDate(),
        nominal: toSafeNum(totalAlloc),
        nonUnitAlokasi: normalizedNonUnitAlloc,
        metode: (payMethod || 'Transfer Bank').trim() || 'Transfer Bank',
        buktiFoto: safeProofPhoto,
        catatan: safePayNote,
      });

      // Save per-unit allocations & increment Sewa Hak Milik progress if full monthly installment met
      for (const it of selectedTxItems) {
        const alloc = normalizedAllocations[it.id] || 0;
        if (alloc <= 0) continue;

        const prevAlokasi = toSafeNum(it.dibayarAlokasi);
        const safeHargaSewa = toSafeNum(it.hargaSewa);
        const nextAlokasi = prevAlokasi + alloc;
        const safePeriode = toSafeNum(it.periodeHakMilikBulan) || 12;
        let nextPembayaranKe = toSafeNum(it.pembayaranKe);
        let nextStatusHm = it.statusHakMilik || '';
        if (it.programSewa === 'Sewa Hak Milik' && nextAlokasi >= safeHargaSewa) {
          nextPembayaranKe = Math.min(safePeriode, Math.max(1, nextPembayaranKe || 1));
          if (nextPembayaranKe >= safePeriode) {
            nextStatusHm = 'Lunas / Hak Milik';
          }
        }

        await upsertRecord('unit_payment_allocations', {
          id: generateId('alloc'),
          userId: currentUser.uid,
          paymentProofId: proofId,
          transactionId: selectedTx.id,
          transactionUnitItemId: it.id,
          unitId: it.unitId,
          kodeUnit: it.kodeUnit || '',
          nominalAlokasi: alloc,
          pembayaranKeSnapshot: nextPembayaranKe,
        });

        await upsertRecord('transaction_unit_items', {
          ...it,
          userId: currentUser.uid,
          kodeUnit: it.kodeUnit || '',
          namaUnit: it.namaUnit || '',
          durasiHari: toSafeNum(it.durasiHari) || 30,
          hargaSewa: safeHargaSewa,
          dibayarAlokasi: nextAlokasi,
          periodeHakMilikBulan: it.programSewa === 'Sewa Hak Milik' ? safePeriode : 0,
          pembayaranKe: nextPembayaranKe,
          statusHakMilik: nextStatusHm,
          catatan: it.catatan || '',
        });
      }

      const nextTotalDibayar = Math.min(safeTotalTagihan, prevTotalDibayar + totalAlloc);
      const nextSisa = Math.max(0, safeTotalTagihan - nextTotalDibayar);
      const nextStatusBayar: PaymentStatus =
        nextSisa === 0 && safeTotalTagihan > 0
          ? 'Lunas'
          : prevTotalDibayar === 0 && nextTotalDibayar < safeTotalTagihan
            ? 'DP / Uang Muka'
            : 'Dibayar Sebagian';

      const sanitizedExtensions = (selectedTx.extensionHistory || [])
        .filter((ex): ex is NonNullable<typeof ex> => Boolean(ex && typeof ex === 'object'))
        .map((ex) => ({
          id: ex.id || generateId('ext'),
          tanggalPerpanjangan: ex.tanggalPerpanjangan || '',
          childTransactionId: ex.childTransactionId || '',
          childInvoiceNumber: ex.childInvoiceNumber || '',
          durasiHariTambahan: toSafeNum(ex.durasiHariTambahan),
          tanggalJatuhTempoBaru: ex.tanggalJatuhTempoBaru || '',
          nominal: toSafeNum(ex.nominal),
          biayaLain: toSafeNum(ex.biayaLain),
          catatanBiayaLain: ex.catatanBiayaLain || '',
          metodePembayaran: ex.metodePembayaran || '',
          buktiFoto: ex.buktiFoto || '',
          catatan: ex.catatan || '',
        }));

      const sanitizedAuditLogs = (selectedTx.officerAuditLogs || [])
        .filter((log): log is NonNullable<typeof log> => Boolean(log && typeof log === 'object'))
        .map((log) => ({
          timestamp: log.timestamp || '',
          previousName: log.previousName || '',
          newName: log.newName || '',
          reason: log.reason || '',
        }));

      const shouldAutoActivateRental =
        selectedTx.statusPenyewaan === 'Booking' && nextTotalDibayar > 0;
      const nextStatusPenyewaan: RentalStatus = shouldAutoActivateRental
        ? 'Dalam Penyewaan'
        : selectedTx.statusPenyewaan;

      await upsertRecord('transactions', {
        ...selectedTx,
        userId: currentUser.uid,
        customerNama: selectedTx.customerNama || '',
        customerNik: selectedTx.customerNik || '',
        customerWa: selectedTx.customerWa || '',
        lokasiPenggunaan: selectedTx.lokasiPenggunaan || '',
        gpsLat:
          typeof selectedTx.gpsLat === 'number' && Number.isFinite(selectedTx.gpsLat)
            ? selectedTx.gpsLat
            : null,
        gpsLng:
          typeof selectedTx.gpsLng === 'number' && Number.isFinite(selectedTx.gpsLng)
            ? selectedTx.gpsLng
            : null,
        googleMapsUrl: selectedTx.googleMapsUrl || '',
        durasiHari: toSafeNum(selectedTx.durasiHari) || 30,
        subtotalSewa: toSafeNum(selectedTx.subtotalSewa),
        ongkir: toSafeNum(selectedTx.ongkir),
        deposit: toSafeNum(selectedTx.deposit),
        biayaLain: toSafeNum(selectedTx.biayaLain),
        catatanBiayaLain: selectedTx.catatanBiayaLain || '',
        diskon: toSafeNum(selectedTx.diskon),
        totalTagihan: safeTotalTagihan,
        totalDibayar: nextTotalDibayar,
        sisaTagihan: nextSisa,
        statusPembayaran: nextStatusBayar,
        statusPenyewaan: nextStatusPenyewaan,
        namaPetugas: selectedTx.namaPetugas || '',
        metodePembayaran: selectedTx.metodePembayaran || 'Transfer Bank',
        parentTransactionId: selectedTx.parentTransactionId || '',
        isExtension: Boolean(selectedTx.isExtension),
        extensionHistory: sanitizedExtensions,
        officerAuditLogs: sanitizedAuditLogs,
        fotoSerahTerima: selectedTx.fotoSerahTerima || '',
        fotoUnitFreezer: selectedTx.fotoUnitFreezer || '',
        fotoDepanLokasi: selectedTx.fotoDepanLokasi || '',
        catatan: selectedTx.catatan || '',
        ...(selectedTx.clientCreatedAt ? { clientCreatedAt: selectedTx.clientCreatedAt } : {}),
      });

      // Automatically mark unreturned booked units as "Sedang disewa" once payment is recorded
      let autoRentedUnitCount = 0;
      if (nextStatusPenyewaan === 'Dalam Penyewaan' && nextTotalDibayar > 0) {
        const seenUnitIds = new Set<string>();
        for (const it of selectedTxItems) {
          if (!it.unitId || seenUnitIds.has(it.unitId)) continue;
          seenUnitIds.add(it.unitId);
          if (returnedUnitIdSet.has(it.unitId)) continue;

          const unitDoc = data.freezer_units.find((u) => u.id === it.unitId);
          if (!unitDoc || NON_RENTABLE_UNIT_STATUSES.has(unitDoc.statusUnit)) continue;
          if (unitDoc.statusUnit !== 'Sedang disewa') {
            await upsertRecord('freezer_units', {
              ...unitDoc,
              statusUnit: 'Sedang disewa',
              lokasiUnit: selectedTx.lokasiPenggunaan || unitDoc.lokasiUnit,
              gpsLat:
                typeof selectedTx.gpsLat === 'number' && Number.isFinite(selectedTx.gpsLat)
                  ? selectedTx.gpsLat
                  : unitDoc.gpsLat,
              gpsLng:
                typeof selectedTx.gpsLng === 'number' && Number.isFinite(selectedTx.gpsLng)
                  ? selectedTx.gpsLng
                  : unitDoc.gpsLng,
            });
            autoRentedUnitCount += 1;
          }
        }
      }

      setShowPaymentModal(false);
      notify(
        autoRentedUnitCount > 0 || shouldAutoActivateRental
          ? `Pembayaran ${formatRupiah(totalAlloc)} berhasil dicatat & status unit otomatis berubah menjadi Sedang disewa.`
          : normalizedNonUnitAlloc > 0
            ? `Pembayaran ${formatRupiah(totalAlloc)} (unit + biaya tambahan) berhasil dicatat.`
            : `Pembayaran ${formatRupiah(totalAlloc)} & alokasi per unit berhasil dicatat.`,
        'success'
      );
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Gagal menyimpan alokasi pembayaran.';
      if (
        rawMsg.includes('auth/user-token-expired') ||
        rawMsg.includes('auth/id-token-expired') ||
        rawMsg.includes('unauthenticated')
      ) {
        notify('Sesi login Firebase telah berakhir. Silakan login ulang lalu coba simpan pembayaran lagi.', 'error');
      } else {
        notify(rawMsg, 'error');
      }
    } finally {
      setSavingPayment(false);
    }
  };

  // Save Digital Signatures (Customer + Permanent Officer & Owner Snapshots from Settings)
  const openSignatureModal = () => {
    if (!selectedTx) return;
    const txCustomer = data.customers.find((c) => c.id === selectedTx.customerId);
    setSigCustomer(selectedTxSig?.customerSignature || txCustomer?.customerSignature || '');
    setShowSigModal(true);
  };

  const handleSaveSignatures = async () => {
    if (!user || !selectedTx) return;
    try {
      const sigDoc: TransactionSignature = {
        id: selectedTxSig?.id || `sig_${selectedTx.id}`,
        userId: user.uid,
        transactionId: selectedTx.id,
        customerSignature: sigCustomer,
        officerSignature: settings.officerSignature || selectedTxSig?.officerSignature || '',
        ownerSignatureSnapshot: settings.ownerSignature || '',
        customerName: toUpperText(selectedTx.customerNama),
        officerName: toUpperText(settings.officerName?.trim() || selectedTx.namaPetugas || ''),
        ownerName: toUpperText(settings.ownerName),
        signedAt: new Date().toISOString(),
      };
      await upsertRecord('transaction_signatures', sigDoc);
      const txCustomer = data.customers.find((c) => c.id === selectedTx.customerId);
      if (txCustomer && sigCustomer && !txCustomer.customerSignature) {
        await upsertRecord('customers', {
          ...txCustomer,
          customerSignature: sigCustomer,
        });
      }
      setShowSigModal(false);
      notify('Tanda tangan digital & snapshot TTD Owner/Petugas tersimpan.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan tanda tangan.', 'error');
    }
  };

  // Extend Rental (Perpanjangan Sewa)
  const openExtensionModal = () => {
    if (!selectedTx) return;
    setExtDays(selectedTx.durasiHari || 30);
    setExtNominal(selectedTx.subtotalSewa || 0);
    setExtBiayaLain(0);
    setExtBiayaLainNote('');
    setExtPayMethod('Transfer');
    setExtPayPhoto(['']);
    setExtMarkPaid(true);
    setExtNote('');
    setShowExtModal(true);
  };

  const handleCreateExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTx) return;

    try {
      const newInv = generateInvoiceCode(data.transactions.map((t) => t.nomorInvoice));
      const newStart = selectedTx.tanggalAkhir || todayIsoDate();
      const safeExtDays = Number(extDays) > 0 ? Number(extDays) : 30;
      const newEnd = addDaysIso(newStart, safeExtDays);
      const childId = generateId('tx');
      const nominalVal = Number(extNominal) || 0;
      const biayaLainVal = Number(extBiayaLain) || 0;
      const totalExtTagihan = Math.max(0, nominalVal + biayaLainVal);
      const isPaidNow = extMarkPaid && totalExtTagihan > 0;
      const proofPhoto = extPayPhoto[0] || '';
      const resolvedExtBiayaNote = toUpperText(extBiayaLainNote);
      const resolvedExtNote = toUpperText(extNote);

      const childTx: Transaction = {
        ...selectedTx,
        id: childId,
        clientCreatedAt: undefined,
        clientUpdatedAt: undefined,
        createdAt: undefined,
        updatedAt: undefined,
        nomorInvoice: newInv,
        tanggalMulai: newStart,
        tanggalAkhir: newEnd,
        tanggalJatuhTempo: newEnd,
        durasiHari: safeExtDays,
        subtotalSewa: nominalVal,
        ongkir: 0,
        deposit: 0,
        biayaLain: biayaLainVal,
        catatanBiayaLain: resolvedExtBiayaNote,
        diskon: 0,
        totalTagihan: totalExtTagihan,
        totalDibayar: isPaidNow ? totalExtTagihan : 0,
        sisaTagihan: isPaidNow ? 0 : totalExtTagihan,
        statusPembayaran: isPaidNow ? 'Lunas' : 'Belum Bayar',
        statusPenyewaan: 'Dalam Penyewaan',
        namaPetugas: toUpperText(settings.officerName?.trim() || selectedTx.namaPetugas || user.displayName || 'Petugas'),
        metodePembayaran: extPayMethod,
        parentTransactionId: selectedTx.id,
        isExtension: true,
        extensionHistory: [],
        officerAuditLogs: [],
        catatan: resolvedExtNote || `PERPANJANGAN DARI ${selectedTx.nomorInvoice} (${extPayMethod})`,
      };

      await upsertRecord('transactions', childTx);

      const parentCust = data.customers.find((c) => c.id === selectedTx.customerId);
      const inheritedCustomerSig = selectedTxSig?.customerSignature || parentCust?.customerSignature || '';
      if (inheritedCustomerSig) {
        await upsertRecord('transaction_signatures', {
          id: `sig_${childId}`,
          userId: user.uid,
          transactionId: childId,
          customerSignature: inheritedCustomerSig,
          officerSignature: settings.officerSignature || selectedTxSig?.officerSignature || '',
          ownerSignatureSnapshot: settings.ownerSignature || '',
          customerName: toUpperText(selectedTx.customerNama),
          officerName: toUpperText(childTx.namaPetugas),
          ownerName: toUpperText(settings.ownerName),
          signedAt: new Date().toISOString(),
        });
      }

      let extProofId = '';
      if (isPaidNow || proofPhoto) {
        extProofId = generateId('pay');
        await upsertRecord('payment_proofs', {
          id: extProofId,
          userId: user.uid,
          transactionId: childId,
          customerId: selectedTx.customerId,
          tanggalBayar: todayIsoDate(),
          nominal: isPaidNow ? totalExtTagihan : 0,
          nonUnitAlokasi: isPaidNow ? biayaLainVal : 0,
          metode: extPayMethod,
          buktiFoto: proofPhoto,
          catatan: resolvedExtNote || `PEMBAYARAN PERPANJANGAN ${newInv} (${extPayMethod})`,
        });
      }

      // Clone unit items for the extension & increment pembayaranKe for Sewa Hak Milik!
      const perUnitPrice =
        selectedTxItems.length > 0 ? Math.round(nominalVal / selectedTxItems.length) : 0;
      for (const it of selectedTxItems) {
        const nextKe =
          it.programSewa === 'Sewa Hak Milik'
            ? Math.min(it.periodeHakMilikBulan || 12, (it.pembayaranKe || 1) + 1)
            : 0;
        const clonedItemId = generateId('item');
        const itemPrice = perUnitPrice || it.hargaSewa;
        await upsertRecord('transaction_unit_items', {
          ...it,
          id: clonedItemId,
          clientCreatedAt: undefined,
          clientUpdatedAt: undefined,
          createdAt: undefined,
          updatedAt: undefined,
          transactionId: childId,
          durasiHari: safeExtDays,
          hargaSewa: itemPrice,
          dibayarAlokasi: isPaidNow ? itemPrice : 0,
          pembayaranKe: nextKe,
          statusHakMilik:
            it.programSewa === 'Sewa Hak Milik'
              ? nextKe >= (it.periodeHakMilikBulan || 12)
                ? 'Lunas / Hak Milik'
                : 'Berjalan'
              : '',
        });

        if (isPaidNow && extProofId && itemPrice > 0) {
          await upsertRecord('unit_payment_allocations', {
            id: generateId('alloc'),
            userId: user.uid,
            paymentProofId: extProofId,
            transactionId: childId,
            transactionUnitItemId: clonedItemId,
            unitId: it.unitId,
            kodeUnit: it.kodeUnit,
            nominalAlokasi: itemPrice,
            pembayaranKeSnapshot: nextKe,
          });
        }
      }

      // Update parent transaction extensionHistory & due date
      const nextHistory = [
        ...(selectedTx.extensionHistory || []),
        {
          id: generateId('ext'),
          tanggalPerpanjangan: todayIsoDate(),
          childTransactionId: childId,
          childInvoiceNumber: newInv,
          durasiHariTambahan: safeExtDays,
          tanggalJatuhTempoBaru: newEnd,
          nominal: nominalVal,
          biayaLain: biayaLainVal,
          catatanBiayaLain: resolvedExtBiayaNote,
          metodePembayaran: extPayMethod,
          buktiFoto: proofPhoto,
          catatan: resolvedExtNote,
        },
      ];
      await upsertRecord('transactions', {
        ...selectedTx,
        tanggalAkhir: newEnd,
        tanggalJatuhTempo: newEnd,
        extensionHistory: nextHistory,
      });

      setShowExtModal(false);
      setSelectedTxId(childId);
      notify(
        `Perpanjangan sewa ${newInv} (${extPayMethod}) berhasil dibuat hingga ${formatDateId(newEnd)}.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat perpanjangan sewa.', 'error');
    }
  };

  // Unit Kembali (Pengembalian Unit langsung dari Detail Transaksi)
  const openUnitReturnModal = (preferredUnitId?: string) => {
    if (!selectedTx) return;
    const candidateUnitId =
      preferredUnitId && !returnedUnitIdSet.has(preferredUnitId)
        ? preferredUnitId
        : unreturnedTxItems[0]?.unitId || '';
    if (!candidateUnitId) {
      notify('Seluruh unit pada transaksi ini sudah tercatat dikembalikan.', 'info');
      return;
    }
    setReturnUnitId(candidateUnitId);
    setReturnDate(todayIsoDate());
    setReturnCondition('Baik');
    setReturnNote('');
    setReturnOfficerName(
      settings.officerName?.trim() || selectedTx.namaPetugas || user?.displayName || ''
    );
    setReturnPhotos(['', '', '', '']);
    setReturnCustomerSig('');
    setShowReturnModal(true);
  };

  const handleSubmitUnitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTx || savingReturn) return;

    const validation = validateUnitReturnInput({
      unitId: returnUnitId,
      alreadyReturnedUnitIds: returnedUnitIdSet,
      kondisi: returnCondition,
      fotoSlots: returnPhotos,
      customerSignature: returnCustomerSig,
      catatanKondisi: returnNote,
    });
    if (!validation.ok) {
      notify(validation.error, 'error');
      return;
    }

    const item = selectedTxItems.find((i) => i.unitId === returnUnitId);
    if (!item) {
      notify('Data unit transaksi tidak ditemukan.', 'error');
      return;
    }

    setSavingReturn(true);
    try {
      const outcome = SIMPLE_RETURN_OUTCOMES[returnCondition];
      const nomorDokumen = generateReturnCode(data.freezer_returns.map((r) => r.nomorDokumen));
      const resolvedOfficer =
        toUpperText(returnOfficerName) ||
        toUpperText(settings.officerName) ||
        toUpperText(user.displayName) ||
        'PETUGAS';

      const retRecord: FreezerReturn = {
        id: generateId('ret'),
        userId: user.uid,
        nomorDokumen,
        transactionId: selectedTx.id,
        nomorInvoice: selectedTx.nomorInvoice,
        customerId: selectedTx.customerId,
        customerNama: toUpperText(selectedTx.customerNama),
        unitId: item.unitId,
        kodeUnit: toUpperText(item.kodeUnit),
        namaUnit: toUpperText(item.namaUnit),
        tanggalPengembalian: returnDate || todayIsoDate(),
        kondisiKembali: returnCondition,
        statusUnitBaru: outcome.statusUnitBaru,
        catatanKondisi: toUpperText(returnNote),
        fotoSlots: returnPhotos.filter(Boolean).slice(0, 4),
        customerSignature: returnCustomerSig,
        officerSignature: settings.officerSignature || '',
        namaPetugas: resolvedOfficer,
      };

      await upsertRecord('freezer_returns', retRecord);

      const unitDoc = data.freezer_units.find((u) => u.id === item.unitId);
      if (unitDoc) {
        const updatedUnit = buildUpdatedUnitAfterReturn({
          unit: unitDoc,
          condition: returnCondition,
          catatanKondisi: returnNote,
          tanggalPengembalian: retRecord.tanggalPengembalian,
          namaPetugas: resolvedOfficer,
          nomorDokumen,
          customerNama: selectedTx.customerNama,
          nomorInvoice: selectedTx.nomorInvoice,
        });
        await upsertRecord('freezer_units', updatedUnit);
      }

      const txTransition = resolveTransactionRentalStatusAfterReturn({
        transaction: selectedTx,
        txItems: selectedTxItems,
        existingReturns: selectedTxReturns,
        newlyReturnedUnitId: item.unitId,
      });

      if (txTransition.allUnitsReturned && selectedTx.statusPenyewaan !== 'Selesai') {
        await upsertRecord('transactions', {
          ...selectedTx,
          statusPenyewaan: 'Selesai',
        });
      }

      setShowReturnModal(false);
      const statusDetail =
        outcome.statusUnitBaru === 'Tersedia'
          ? 'Unit Tersedia (siap disewakan kembali)'
          : outcome.statusUnitBaru === 'Maintenance'
            ? 'Unit Maintenance (tidak dapat disewakan selama perbaikan)'
            : 'Unit Hilang (tercatat untuk tindak lanjut)';
      notify(
        `Pengembalian ${nomorDokumen} berhasil disimpan. ${item.kodeUnit} → ${statusDetail}${
          txTransition.allUnitsReturned ? '. Transaksi → Selesai.' : '.'
        }`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan pengembalian unit.', 'error');
    } finally {
      setSavingReturn(false);
    }
  };

  const handleShareWhatsApp = async (tx: Transaction) => {
    const items = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
    const customer = data.customers.find((c) => c.id === tx.customerId) || null;
    const msg = buildTransactionWhatsAppMessage({
      tx,
      items,
      customer,
      companyName: settings.companyName,
      paymentMethods: settings.paymentMethods,
    });

    if (navigator.share) {
      try {
        await navigator.share({ title: `Invoice ${tx.nomorInvoice}`, text: msg });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Fallback to wa.me
      }
    }

    const waPhone = tx.customerWa || customer?.noWa || customer?.noHp || '';
    const waUrl = buildWhatsAppLink(waPhone, msg);
    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  useEffect(() => {
    setDetailPinDraft(null);
  }, [selectedTxId]);

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.transactions
      .filter((t) => {
        if (statusFilter !== 'ALL' && t.statusPenyewaan !== statusFilter && t.statusPembayaran !== statusFilter) {
          return false;
        }
        if (!q) return true;
        return (
          t.nomorInvoice.toLowerCase().includes(q) ||
          (t.customerNama || '').toLowerCase().includes(q) ||
          (t.customerNik || '').toLowerCase().includes(q) ||
          (t.lokasiPenggunaan || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.clientCreatedAt || '').localeCompare(a.clientCreatedAt || ''));
  }, [data.transactions, search, statusFilter]);

  const mappedTxPoints = useMemo<OverviewMapPoint[]>(() => {
    const todayIso = todayIsoDate();
    const activePoints = buildActiveRentalMapPoints({
      transactions: filteredTx,
      items: data.transaction_unit_items,
      units: data.freezer_units,
      customers: data.customers,
      returns: data.freezer_returns,
      referenceDate: todayIso,
    });

    // Group active unit points by transaction so each active transaction shows 1 clean pin
    // with its active rented unit codes (zero deleted, finished, cancelled, or returned history pins)
    const byTx = new Map<string, { tx: Transaction; unitCodes: string[]; lat: number; lng: number; address: string }>();
    for (const pt of activePoints) {
      const tx = filteredTx.find((t) => t.id === pt.transactionId);
      if (!tx) continue;
      const existing = byTx.get(tx.id);
      if (existing) {
        if (!existing.unitCodes.includes(pt.kodeUnit)) {
          existing.unitCodes.push(pt.kodeUnit);
        }
      } else {
        byTx.set(tx.id, {
          tx,
          unitCodes: [pt.kodeUnit],
          lat: pt.lat,
          lng: pt.lng,
          address: pt.lokasi,
        });
      }
    }

    return Array.from(byTx.values()).map(({ tx, unitCodes, lat, lng, address }) => ({
      id: tx.id,
      title: `${tx.nomorInvoice} · ${tx.customerNama}`,
      subtitle: `${unitCodes.join(', ')} · ${tx.statusPembayaran}`,
      address,
      lat,
      lng,
    }));
  }, [filteredTx, data.transaction_unit_items, data.freezer_units, data.customers, data.freezer_returns]);

  const syncTxLocationToCloud = async (
    tx: Transaction,
    lat: number,
    lng: number,
    googleMapsUrl: string,
    updatedAddress?: string
  ) => {
    if (tx.statusPenyewaan === 'Dibatalkan') {
      notify('Transaksi yang dibatalkan tidak dapat diubah.', 'warning');
      return;
    }
    const nextAddress = updatedAddress?.trim() ? updatedAddress.trim().toUpperCase() : tx.lokasiPenggunaan;
    await upsertRecord('transactions', {
      ...tx,
      lokasiPenggunaan: nextAddress,
      gpsLat: lat,
      gpsLng: lng,
      googleMapsUrl,
    });
    const isActive = tx.statusPenyewaan === 'Dalam Penyewaan' || tx.statusPenyewaan === 'Booking';
    if (isActive) {
      const items = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
      for (const it of items) {
        const unit = data.freezer_units.find((u) => u.id === it.unitId);
        if (unit) {
          await upsertRecord('freezer_units', {
            ...unit,
            lokasiUnit: nextAddress || unit.lokasiUnit,
            gpsLat: lat,
            gpsLng: lng,
          });
        }
      }
    }
  };

  const handleSaveDetailTxPin = async () => {
    if (!selectedTx || !detailPinDraft) return;
    setSavingDetailPin(true);
    try {
      await syncTxLocationToCloud(
        selectedTx,
        detailPinDraft.lat,
        detailPinDraft.lng,
        detailPinDraft.googleMapsUrl,
        detailPinDraft.formattedAddress
      );
      setDetailPinDraft(null);
      notify('Alamat & koordinat lokasi pemasangan transaksi berhasil diperbarui.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui koordinat transaksi.', 'error');
    } finally {
      setSavingDetailPin(false);
    }
  };

  const handleOverviewTxDrag = async (
    txId: string,
    lat: number,
    lng: number,
    googleMapsUrl: string
  ) => {
    const target = data.transactions.find((t) => t.id === txId);
    if (!target) return;
    try {
      await syncTxLocationToCloud(target, lat, lng, googleMapsUrl);
      notify(`Titik GPS ${target.nomorInvoice} diperbarui (${lat.toFixed(5)}, ${lng.toFixed(5)}).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui titik GPS transaksi.', 'error');
    }
  };

  const handleGeocodeTxAddress = async () => {
    const trimmed = lokasiPenggunaan.trim();
    if (!trimmed || trimmed.length < 4) {
      notify('Ketik alamat lokasi penggunaan terlebih dahulu.', 'warning');
      return;
    }
    setTxGeoBusy(true);
    setTxPinStatus('Mencari koordinat dari alamat...');
    try {
      const res = await geocodeAddressViaProxy(trimmed);
      if (res.found && res.result) {
        const lat = Number(res.result.lat.toFixed(6));
        const lng = Number(res.result.lng.toFixed(6));
        const mapsUrl = buildGoogleMapsUrl(lat, lng);
        const hasManualCoords =
          typeof txGpsLat === 'number' &&
          typeof txGpsLng === 'number' &&
          (Math.abs(txGpsLat - lat) > 0.00001 || Math.abs(txGpsLng - lng) > 0.00001);

        if (hasManualCoords) {
          setPendingTxGeoConfirm({ lat, lng, googleMapsUrl: mapsUrl });
          setTxPinStatus('Titik koordinat baru ditemukan — konfirmasi jika ingin mengganti koordinat yang sudah ada.');
          notify('Koordinat baru ditemukan — konfirmasi sebelum menimpa titik manual.', 'info');
        } else {
          setPendingTxGeoConfirm(null);
          setTxGpsLat(lat);
          setTxGpsLng(lng);
          setTxGoogleMapsUrl(mapsUrl);
          setTxPinStatus('Marker peta berhasil disinkronkan dengan alamat. Geser marker jika perlu presisi.');
          notify('Koordinat lokasi ditemukan di OpenStreetMap.', 'success');
        }
      } else {
        setTxPinStatus(res.error || 'Alamat belum ditemukan. Geser marker langsung di peta.');
        notify(res.error || 'Alamat tidak ditemukan di OpenStreetMap.', 'warning');
      }
    } catch {
      setTxPinStatus('Gagal mencari koordinat. Anda bisa langsung geser marker di peta.');
    } finally {
      setTxGeoBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-100">Transaksi Sewa (Single &amp; Multi-Unit)</h2>
          <p className="text-xs text-slate-400">
            {data.transactions.length} transaksi · {availableUnits.length} unit tersedia · {mappedTxPoints.length} bertitik GPS
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowOverviewMap((v) => !v)}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              showOverviewMap
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 border-cyan-300/40 text-white shadow-[0_0_14px_rgba(56,189,248,0.28)]'
                : 'bg-[#131F35] border-sky-400/25 text-white hover:bg-[#0B1220]'
            }`}
          >
            <MapPin className="w-4 h-4 text-cyan-300" />
            {showOverviewMap ? 'Tutup Peta' : `Peta Transaksi (${mappedTxPoints.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
            className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Transaksi Baru
          </button>
        </div>
      </div>

      {/* Interactive Overview Google Map for Transactions */}
      {showOverviewMap && (
        <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-4 space-y-2.5">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-cyan-300" />
              Peta Interaktif Lokasi Transaksi Sewa (OpenStreetMap)
            </h3>
            <p className="text-[11px] text-slate-400">
              Klik marker untuk info invoice, atau tahan &amp; geser marker untuk koreksi titik pemasangan unit secara langsung.
            </p>
          </div>
          <GoogleLocationsOverviewMap
            points={mappedTxPoints}
            heightClass="h-[270px] sm:h-[320px]"
            emptyText="Belum ada transaksi dengan titik koordinat GPS. Pilih lokasi pada form Transaksi Baru atau Detail Transaksi."
            onMarkerDragEnd={handleOverviewTxDrag}
            onSelectPoint={(id) => setSelectedTxId(id)}
            actionLabel="Buka Transaksi"
          />
        </div>
      )}

      {/* Filter & Search */}
      <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-3.5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. invoice, pelanggan, NIK, atau lokasi..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm focus:outline-none focus:border-sky-400 focus:bg-[#0D1C3D]"
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {['ALL', ...RENTAL_STATUSES, ...PAYMENT_STATUSES].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white'
                  : 'bg-white/10 text-slate-300 hover:bg-white/15'
              }`}
            >
              {st === 'ALL' ? 'Semua' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Transactions List */}
      {filteredTx.length === 0 ? (
        <div className="rounded-2xl bg-[#111B2E]/80 backdrop-blur-md border border-dashed border-sky-400/25 p-8 text-center">
          <p className="text-sm font-semibold text-slate-100">Belum ada transaksi sewa</p>
          <p className="mt-1 text-xs text-slate-400">
            Pastikan sudah ada Pelanggan dan Unit berstatus &ldquo;Tersedia&rdquo; untuk membuat transaksi sewa.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTx.map((tx) => {
            const items = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
            return (
              <div
                key={tx.id}
                onClick={() => setSelectedTxId(tx.id)}
                className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-4 hover:border-cyan-400/50 transition-colors cursor-pointer space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-mono font-bold text-white">{tx.nomorInvoice}</span>
                    {tx.isExtension && (
                      <span className="ml-2 text-cyan-300 font-semibold">· Perpanjangan</span>
                    )}
                    <span className="text-slate-300 mx-1.5">·</span>
                    <span className="font-semibold text-slate-300">{tx.statusPenyewaan}</span>
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      tx.statusPembayaran === 'Lunas'
                        ? 'text-emerald-300'
                        : tx.statusPembayaran === 'Terlambat'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                    }`}
                  >
                    {tx.statusPembayaran}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-100 truncate">{tx.customerNama}</h3>
                    <p className="text-xs text-slate-400 truncate">
                      {items.length} unit ({items.map((i) => i.kodeUnit).join(', ') || '-'}) · Jatuh tempo{' '}
                      <span className="font-mono">{formatDateId(tx.tanggalJatuhTempo)}</span>
                    </p>
                  </div>
                  <div className="text-left sm:text-right font-mono tabular-nums shrink-0">
                    <p className="text-sm font-bold text-slate-100">{formatRupiah(tx.totalTagihan)}</p>
                    <p className="text-xs text-slate-400">
                      Sisa: <strong className={tx.sisaTagihan > 0 ? 'text-rose-300' : 'text-emerald-300'}>{formatRupiah(tx.sisaTagihan)}</strong>
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Transaction Detail Modal */}
      {selectedTx && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedTxId(null)}
        >
          <div
            className="w-full max-w-2xl bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between shrink-0">
              <div>
                <p className="text-xs font-mono font-bold text-cyan-300">{selectedTx.nomorInvoice}</p>
                <h3 className="text-base font-bold text-slate-100">{selectedTx.customerNama}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTxId(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Primary Action Toolbar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={
                    selectedTx.statusPenyewaan === 'Dibatalkan' ||
                    selectedTx.statusPembayaran === 'Lunas' ||
                    (Number(selectedTx.sisaTagihan) || 0) <= 0
                  }
                  onClick={openPaymentAllocation}
                  className="min-h-[42px] px-3 rounded-xl bg-[#10B981] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-600 disabled:opacity-50"
                >
                  <Wallet className="w-4 h-4" />
                  {selectedTx.statusPembayaran === 'Lunas' || (Number(selectedTx.sisaTagihan) || 0) <= 0
                    ? 'Sudah Lunas'
                    : 'Bayar / Alokasi'}
                </button>
                <button
                  type="button"
                  onClick={openSignatureModal}
                  className="min-h-[42px] px-3 rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0284C7]"
                >
                  <PenTool className="w-4 h-4" />
                  Tanda Tangan
                </button>
                <button
                  type="button"
                  disabled={selectedTx.statusPenyewaan === 'Dibatalkan'}
                  onClick={openExtensionModal}
                  className="min-h-[42px] px-3 rounded-xl border border-cyan-400/45 text-cyan-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-sky-500/20 disabled:opacity-50"
                >
                  <CalendarPlus className="w-4 h-4" />
                  Perpanjang
                </button>
                <button
                  type="button"
                  onClick={() => handleShareWhatsApp(selectedTx)}
                  className="min-h-[42px] px-3 rounded-xl border border-sky-400/25 text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0B1220]"
                >
                  <Share2 className="w-4 h-4 text-emerald-300" />
                  Bagikan WA
                </button>
                <button
                  type="button"
                  disabled={
                    selectedTx.statusPenyewaan === 'Dibatalkan' ||
                    selectedTxItems.length === 0 ||
                    unreturnedTxItems.length === 0
                  }
                  onClick={() => openUnitReturnModal()}
                  className={`col-span-2 sm:col-span-4 min-h-[44px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                    unreturnedTxItems.length === 0 && selectedTxItems.length > 0
                      ? 'bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 cursor-default'
                      : 'bg-amber-500 text-white hover:bg-amber-600 disabled:opacity-50'
                  }`}
                >
                  {unreturnedTxItems.length === 0 && selectedTxItems.length > 0 ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Semua Unit Sudah Kembali ({selectedTxReturns.length}/{selectedTxItems.length})
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-4 h-4" />
                      Unit Kembali
                      {selectedTxItems.length > 1
                        ? ` (${selectedTxReturns.length}/${selectedTxItems.length} kembali)`
                        : ''}
                    </>
                  )}
                </button>
              </div>

              {/* PDF & Print Actions */}
              <div className="rounded-xl bg-[#0B1220] border border-sky-400/20 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-sky-400/18">
                  <span className="text-[11px] font-semibold text-slate-300">
                    Dokumen PDF &amp; Cetak A4
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-100 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoOpenPdf}
                      onChange={(e) => setAutoOpenPdf(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#0284C7]"
                    />
                    Auto-Buka PDF (Blob Preview)
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={pdfDownloading !== null}
                    onClick={() => {
                      const txSnapshot = selectedTx;
                      const itemsSnapshot = selectedTxItems;
                      const customerSnapshot = data.customers.find((c) => c.id === txSnapshot.customerId);
                      const sigSnapshot = selectedTxSig;
                      const paymentProofsSnapshot = data.payment_proofs;
                      if (autoOpenPdf) {
                        setPdfPreviewDoc({
                          title: `Invoice — ${txSnapshot.nomorInvoice}`,
                          fileName: `Invoice_${txSnapshot.nomorInvoice.replace(/\//g, '-')}.pdf`,
                          generate: async () => {
                            const clean = await prepareTransparentPdfSignatures({
                              signature: sigSnapshot,
                              customer: customerSnapshot,
                              settings,
                            });
                            return generateInvoicePdfPreview({
                              transaction: txSnapshot,
                              items: itemsSnapshot,
                              customer: customerSnapshot,
                              signature: clean.signature,
                              paymentProofs: paymentProofsSnapshot,
                              settings: clean.settings,
                            });
                          },
                        });
                        return;
                      }
                      setPdfDownloading('invoice');
                      requestAnimationFrame(() => {
                        setTimeout(async () => {
                          try {
                            const clean = await prepareTransparentPdfSignatures({
                              signature: sigSnapshot,
                              customer: customerSnapshot,
                              settings,
                            });
                            generateInvoicePdf({
                              transaction: txSnapshot,
                              items: itemsSnapshot,
                              customer: customerSnapshot,
                              signature: clean.signature,
                              paymentProofs: paymentProofsSnapshot,
                              settings: clean.settings,
                              mode: 'download',
                            });
                            notify('PDF Invoice berhasil dibuat dan diunduh.', 'success');
                          } catch {
                            notify('Gagal membuat PDF Invoice.', 'error');
                          } finally {
                            setPdfDownloading(null);
                          }
                        }, 40);
                      });
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)] disabled:opacity-60"
                  >
                    {pdfDownloading === 'invoice' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : autoOpenPdf ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {pdfDownloading === 'invoice'
                      ? 'Membuat Invoice...'
                      : autoOpenPdf
                      ? 'Buka PDF Invoice'
                      : 'Unduh PDF Invoice'}
                  </button>
                  <button
                    type="button"
                    disabled={pdfDownloading !== null}
                    onClick={() => {
                      const txSnapshot = selectedTx;
                      const itemsSnapshot = selectedTxItems;
                      const customerSnapshot = data.customers.find((c) => c.id === txSnapshot.customerId);
                      const sigSnapshot = selectedTxSig;
                      const paymentProofsSnapshot = data.payment_proofs;
                      if (autoOpenPdf) {
                        setPdfPreviewDoc({
                          title: `Surat Perjanjian — ${txSnapshot.nomorInvoice}`,
                          fileName: `Perjanjian_Sewa_${txSnapshot.nomorInvoice.replace(/\//g, '-')}.pdf`,
                          generate: async () => {
                            const clean = await prepareTransparentPdfSignatures({
                              signature: sigSnapshot,
                              customer: customerSnapshot,
                              settings,
                            });
                            return generateContractPdfPreview({
                              transaction: txSnapshot,
                              items: itemsSnapshot,
                              customer: customerSnapshot,
                              signature: clean.signature,
                              paymentProofs: paymentProofsSnapshot,
                              settings: clean.settings,
                            });
                          },
                        });
                        return;
                      }
                      setPdfDownloading('contract');
                      requestAnimationFrame(() => {
                        setTimeout(async () => {
                          try {
                            const clean = await prepareTransparentPdfSignatures({
                              signature: sigSnapshot,
                              customer: customerSnapshot,
                              settings,
                            });
                            generateContractPdf({
                              transaction: txSnapshot,
                              items: itemsSnapshot,
                              customer: customerSnapshot,
                              signature: clean.signature,
                              paymentProofs: paymentProofsSnapshot,
                              settings: clean.settings,
                              mode: 'download',
                            });
                            notify('PDF Surat Perjanjian berhasil dibuat dan diunduh.', 'success');
                          } catch {
                            notify('Gagal membuat PDF Surat Perjanjian.', 'error');
                          } finally {
                            setPdfDownloading(null);
                          }
                        }, 40);
                      });
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#131F35] border border-sky-400/25 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 hover:bg-[#0B1220] disabled:opacity-60"
                  >
                    {pdfDownloading === 'contract' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-white" />
                    )}
                    {pdfDownloading === 'contract'
                      ? 'Membuat Perjanjian...'
                      : autoOpenPdf
                      ? 'Buka Surat Perjanjian'
                      : 'PDF Surat Perjanjian'}
                  </button>
                  <button
                    type="button"
                    disabled={pdfDownloading !== null}
                    onClick={() => {
                      const txSnapshot = selectedTx;
                      const itemsSnapshot = selectedTxItems;
                      const customerSnapshot = data.customers.find((c) => c.id === txSnapshot.customerId);
                      const sigSnapshot = selectedTxSig;
                      const paymentProofsSnapshot = data.payment_proofs;
                      setPdfDownloading('print');
                      requestAnimationFrame(() => {
                        setTimeout(async () => {
                          let blobUrl: string | null = null;
                          try {
                            const clean = await prepareTransparentPdfSignatures({
                              signature: sigSnapshot,
                              customer: customerSnapshot,
                              settings,
                            });
                            const preview = generateInvoicePdfPreview({
                              transaction: txSnapshot,
                              items: itemsSnapshot,
                              customer: customerSnapshot,
                              signature: clean.signature,
                              paymentProofs: paymentProofsSnapshot,
                              settings: clean.settings,
                            });
                            blobUrl = createPdfBlobUrl(preview.data);
                            const ok = await printPdfBlobViaHiddenIframe(blobUrl);
                            if (!ok) {
                              // Fallback to modal view if mobile browser blocks hidden iframe printing
                              setPdfPreviewDoc({
                                title: preview.title,
                                fileName: preview.fileName,
                                data: preview.data,
                              });
                            }
                          } catch {
                            notify('Gagal menyiapkan dokumen cetak A4.', 'error');
                          } finally {
                            if (blobUrl) {
                              const toRevoke = blobUrl;
                              setTimeout(() => URL.revokeObjectURL(toRevoke), 15000);
                            }
                            setPdfDownloading(null);
                          }
                        }, 40);
                      });
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#131F35] border border-sky-400/25 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 hover:bg-[#0B1220] disabled:opacity-60"
                  >
                    {pdfDownloading === 'print' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                    ) : (
                      <Printer className="w-3.5 h-3.5" />
                    )}
                    {pdfDownloading === 'print' ? 'Menyiapkan Cetak...' : 'Cetak A4'}
                  </button>
                </div>

                {pdfDownloading && (
                  <div className="rounded-lg bg-sky-500/15 border border-sky-400/30 px-3 py-2 space-y-1.5">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-cyan-300">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>
                        {pdfDownloading === 'print'
                          ? 'Menyiapkan PDF Blob URL untuk cetak A4...'
                          : `Menyusun dokumen PDF ${
                              pdfDownloading === 'invoice' ? 'Invoice' : 'Surat Perjanjian'
                            } (A4) beserta lampiran foto...`}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-sky-500/20 overflow-hidden">
                      <div className="h-full w-2/3 rounded-full bg-[#0284C7] animate-pulse" />
                    </div>
                  </div>
                )}
              </div>

              {/* Financial & Schedule Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl border border-sky-400/20 p-3">
                  <p className="text-slate-400">Periode</p>
                  <p className="font-mono font-semibold text-slate-100 mt-0.5">
                    {formatDateId(selectedTx.tanggalMulai)} – {formatDateId(selectedTx.tanggalAkhir)}
                  </p>
                </div>
                <div className="rounded-xl border border-sky-400/20 p-3">
                  <p className="text-slate-400">Total Tagihan</p>
                  <p className="font-mono font-bold text-slate-100 mt-0.5">{formatRupiah(selectedTx.totalTagihan)}</p>
                </div>
                <div className="rounded-xl border border-sky-400/20 p-3">
                  <p className="text-slate-400">Dibayar</p>
                  <p className="font-mono font-bold text-emerald-300 mt-0.5">{formatRupiah(selectedTx.totalDibayar)}</p>
                </div>
                <div className="rounded-xl border border-sky-400/20 p-3">
                  <p className="text-slate-400">Sisa Tagihan</p>
                  <p className="font-mono font-bold text-rose-300 mt-0.5">{formatRupiah(selectedTx.sisaTagihan)}</p>
                </div>
              </div>

              {/* Rincian Biaya & Catatan */}
              <div className="rounded-xl border border-sky-400/20 bg-[#0B1220] p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="font-sans text-slate-300">Subtotal Sewa Unit</span>
                  <span className="font-semibold text-slate-100">{formatRupiah(selectedTx.subtotalSewa)}</span>
                </div>
                {Number(selectedTx.ongkir || 0) > 0 && (
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="font-sans text-slate-300">Ongkos Kirim</span>
                    <span className="font-semibold text-slate-100">{formatRupiah(selectedTx.ongkir)}</span>
                  </div>
                )}
                {Number(selectedTx.deposit || 0) > 0 && (
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="font-sans text-slate-300">Deposit / Jaminan</span>
                    <span className="font-semibold text-slate-100">{formatRupiah(selectedTx.deposit)}</span>
                  </div>
                )}
                {(Number(selectedTx.biayaLain || 0) > 0 || selectedTx.catatanBiayaLain) && (
                  <div className="flex justify-between gap-2 font-mono tabular-nums">
                    <span className="font-sans text-slate-300">
                      Biaya Lain{selectedTx.catatanBiayaLain ? ` (${selectedTx.catatanBiayaLain})` : ''}
                    </span>
                    <span className="font-semibold text-slate-100 shrink-0">
                      {formatRupiah(selectedTx.biayaLain || 0)}
                    </span>
                  </div>
                )}
                {Number(selectedTx.diskon || 0) > 0 && (
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="font-sans text-slate-300">Diskon</span>
                    <span className="font-semibold text-rose-300">- {formatRupiah(selectedTx.diskon)}</span>
                  </div>
                )}
                {selectedTx.nomorQuotation && (
                  <div className="pt-1.5 mt-1 border-t border-sky-400/20 flex items-center justify-between gap-2 text-slate-200">
                    <span>
                      <span className="font-semibold text-white">Sumber Quotation: </span>
                      <span className="font-mono font-bold text-cyan-300">
                        {selectedTx.nomorQuotation}
                      </span>
                    </span>
                    {selectedTx.quotationId && (
                      <button
                        type="button"
                        onClick={() =>
                          navigateWithIntent({
                            tab: 'quotations',
                            entityId: selectedTx.quotationId,
                          })
                        }
                        className="text-xs font-semibold text-cyan-300 hover:underline cursor-pointer"
                      >
                        Lihat Arsip Quotation
                      </button>
                    )}
                  </div>
                )}
                {selectedTx.catatan && (
                  <div className="pt-1.5 mt-1 border-t border-sky-400/20 text-slate-200">
                    <span className="font-semibold text-white">Catatan: </span>
                    {selectedTx.catatan}
                  </div>
                )}
              </div>

              {/* Lokasi Pemasangan & Interactive Draggable Google Map */}
              {(() => {
                const txCust = data.customers.find((c) => c.id === selectedTx.customerId);
                const resolvedLat = detailPinDraft
                  ? detailPinDraft.lat
                  : typeof selectedTx.gpsLat === 'number'
                    ? selectedTx.gpsLat
                    : txCust?.gpsLat ?? null;
                const resolvedLng = detailPinDraft
                  ? detailPinDraft.lng
                  : typeof selectedTx.gpsLng === 'number'
                    ? selectedTx.gpsLng
                    : txCust?.gpsLng ?? null;
                const mapsHref =
                  detailPinDraft?.googleMapsUrl ||
                  selectedTx.googleMapsUrl ||
                  buildGoogleMapsUrl(resolvedLat, resolvedLng);

                return (
                  <div className="rounded-xl border border-sky-400/20 bg-[#0B1220] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                          Lokasi Pemasangan Freezer (Pin Dapat Digeser)
                        </h4>
                        <p className="text-xs text-slate-300 mt-0.5">
                          {detailPinDraft?.formattedAddress ||
                            selectedTx.lokasiPenggunaan ||
                            txCust?.lokasiPenggunaanDefault ||
                            '-'}
                        </p>
                        {detailPinDraft?.formattedAddress && (
                          <p className="text-[11px] font-medium text-emerald-300 mt-0.5">
                            Alamat diperbarui otomatis dari posisi marker baru — klik Simpan untuk menerapkan.
                          </p>
                        )}
                        {mapsHref && (
                          <a
                            href={mapsHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300 underline mt-0.5"
                          >
                            Buka di OpenStreetMap <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      {detailPinDraft && (
                        <button
                          type="button"
                          disabled={savingDetailPin}
                          onClick={handleSaveDetailTxPin}
                          className="min-h-[38px] px-3 rounded-lg bg-[#10B981] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-600 disabled:opacity-60 shrink-0"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {savingDetailPin ? 'Menyimpan...' : 'Simpan Titik & Alamat'}
                        </button>
                      )}
                    </div>
                    <GoogleMapPicker
                      lat={resolvedLat}
                      lng={resolvedLng}
                      reverseGeocodeOnMove
                      heightClass="h-[210px] sm:h-[240px]"
                      markerLabel={`Lokasi ${selectedTx.nomorInvoice} (geser untuk menyesuaikan)`}
                      helperText="Geser marker di peta (atau aktifkan mode Satelit) untuk memperbarui alamat & koordinat secara otomatis, lalu klik Simpan."
                      onSelectLocation={({ lat, lng, googleMapsUrl, formattedAddress }) => {
                        setDetailPinDraft((prev) => ({
                          lat,
                          lng,
                          googleMapsUrl,
                          formattedAddress: formattedAddress
                            ? formattedAddress.trim().toUpperCase()
                            : prev?.formattedAddress,
                        }));
                      }}
                    />
                  </div>
                );
              })()}

              {/* Multi-Unit List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-white">Daftar Unit Sewa ({selectedTxItems.length})</h4>
                <div className="divide-y divide-white/10 rounded-xl border border-sky-400/20">
                  {selectedTxItems.map((it) => {
                    const retInfo = selectedTxReturns.find((r) => r.unitId === it.unitId);
                    return (
                      <div key={it.id} className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-slate-100">
                              <span className="font-mono">{it.kodeUnit}</span> · {it.namaUnit}
                            </p>
                            {retInfo && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                  retInfo.statusUnitBaru === 'Tersedia'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                                    : retInfo.statusUnitBaru === 'Hilang'
                                      ? 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                                      : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                                }`}
                              >
                                Kembali ({retInfo.kondisiKembali}) → {retInfo.statusUnitBaru}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-400">
                            {it.programSewa}
                            {it.programSewa === 'Sewa Hak Milik'
                              ? ` · Periode ${it.periodeHakMilikBulan} bln · Pembayaran ke-${it.pembayaranKe} (${it.statusHakMilik || 'Berjalan'})`
                              : ` · ${it.durasiHari} hari`}
                          </p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3">
                          <div className="font-mono tabular-nums text-left sm:text-right">
                            <p className="font-bold text-slate-100">{formatRupiah(it.hargaSewa)}</p>
                            <p className="text-[11px] text-emerald-300">
                              Alokasi: {formatRupiah(it.dibayarAlokasi || 0)}
                            </p>
                          </div>
                          {!retInfo && selectedTx.statusPenyewaan !== 'Dibatalkan' && (
                            <button
                              type="button"
                              onClick={() => openUnitReturnModal(it.unitId)}
                              className="min-h-[36px] px-2.5 rounded-lg border border-amber-400/35 bg-amber-500/15 text-amber-200 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-amber-500/25 shrink-0"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Unit Kembali
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Riwayat Pengembalian Unit pada Transaksi Ini */}
              {selectedTxReturns.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
                    Riwayat Pengembalian Unit ({selectedTxReturns.length})
                  </h4>
                  <div className="divide-y divide-white/10 rounded-xl border border-sky-400/25 bg-[#0B1220] text-slate-200">
                    {selectedTxReturns.map((ret) => (
                      <div key={ret.id} className="p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <p className="font-mono font-bold text-white">
                              {ret.nomorDokumen} · {formatDateId(ret.tanggalPengembalian)}
                            </p>
                            <p className="font-semibold text-slate-100">
                              {ret.kodeUnit} ({ret.namaUnit})
                            </p>
                            <p className="text-slate-300">
                              Kondisi:{' '}
                              <strong
                                className={
                                  ret.statusUnitBaru === 'Tersedia'
                                    ? 'text-emerald-300'
                                    : ret.statusUnitBaru === 'Hilang'
                                      ? 'text-rose-300'
                                      : 'text-amber-300'
                                }
                              >
                                {ret.kondisiKembali}
                              </strong>{' '}
                              → Status Unit: <strong>{ret.statusUnitBaru}</strong>
                            </p>
                            {ret.catatanKondisi && (
                              <p className="text-slate-300">Keterangan: {ret.catatanKondisi}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (autoOpenPdf) {
                                setPdfPreviewDoc({
                                  title: `Bukti Pengembalian — ${ret.nomorDokumen}`,
                                  fileName: `Bukti_Pengembalian_${ret.nomorDokumen.replace(/\//g, '-')}.pdf`,
                                  generate: async () => {
                                    const cleanRet = await prepareTransparentReturnSignatures(
                                      ret,
                                      settings.officerSignature
                                    );
                                    return generateReturnPdfPreview({ ret: cleanRet, settings });
                                  },
                                });
                                return;
                              }
                              void (async () => {
                                try {
                                  const cleanRet = await prepareTransparentReturnSignatures(
                                    ret,
                                    settings.officerSignature
                                  );
                                  generateReturnPdf({ ret: cleanRet, settings, mode: 'download' });
                                  notify('PDF Bukti Pengembalian berhasil diunduh.', 'success');
                                } catch {
                                  notify('Gagal membuat PDF Bukti Pengembalian.', 'error');
                                }
                              })();
                            }}
                            className="min-h-[36px] px-2.5 rounded-lg border border-cyan-400/45 text-cyan-300 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-sky-500/20 shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            PDF Bukti
                          </button>
                        </div>

                        {((ret.fotoSlots && ret.fotoSlots.length > 0) || ret.customerSignature) && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {(ret.fotoSlots || []).filter(Boolean).map((src, idx) => (
                              <img
                                key={idx}
                                src={src}
                                alt={`Verifikasi unit kembali ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="w-14 h-14 rounded-lg object-cover border border-sky-400/20"
                              />
                            ))}
                            {ret.customerSignature && (
                              <div className="rounded-lg border border-slate-200 bg-white/95 px-2 py-1 flex flex-col items-center">
                                <img
                                  src={ret.customerSignature}
                                  alt="TTD Pelanggan Pengembalian"
                                  className="h-10 max-w-[110px] object-contain"
                                />
                                <span className="text-[9px] font-semibold text-slate-400">TTD Pelanggan</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Payment History */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-white">
                  Riwayat Pembayaran &amp; Bukti Transfer ({selectedTxPayments.length})
                </h4>
                {selectedTxPayments.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada pembayaran tercatat.</p>
                ) : (
                  <div className="divide-y divide-white/10 rounded-xl border border-sky-400/20">
                    {selectedTxPayments.map((p) => (
                      <div key={p.id} className="p-3 text-xs flex items-center justify-between gap-3">
                        <div>
                          <p className="font-mono font-bold text-emerald-300">{formatRupiah(p.nominal)}</p>
                          <p className="text-slate-400">
                            {formatDateId(p.tanggalBayar)} · {p.metode} {p.catatan ? `· ${p.catatan}` : ''}
                          </p>
                        </div>
                        {p.buktiFoto && (
                          <img
                            src={p.buktiFoto}
                            alt="Bukti transfer"
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-lg object-cover border border-sky-400/20"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Officer Audit Log & Extension History */}
              {(selectedTx.officerAuditLogs?.length || 0) > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-amber-300" />
                    Audit Log Koreksi Petugas
                  </h4>
                  <div className="rounded-xl border border-amber-400/30 bg-amber-500/12 p-3 space-y-1 text-xs">
                    {selectedTx.officerAuditLogs.map((log, i) => (
                      <p key={i} className="text-slate-200">
                        {formatDateId(log.timestamp)}: <strong>{log.previousName}</strong> →{' '}
                        <strong>{log.newName}</strong> ({log.reason})
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {/* Lampiran Foto Dokumentasi Transaksi */}
              {(selectedTx.fotoSerahTerima || selectedTx.fotoUnitFreezer || selectedTx.fotoDepanLokasi) && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-white">Foto Dokumentasi Pemasangan</h4>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Serah Terima', src: selectedTx.fotoSerahTerima },
                      { label: 'Unit Freezer', src: selectedTx.fotoUnitFreezer },
                      { label: 'Depan Lokasi', src: selectedTx.fotoDepanLokasi },
                    ]
                      .filter((p) => Boolean(p.src))
                      .map((p) => (
                        <div key={p.label} className="rounded-xl border border-sky-400/20 overflow-hidden bg-[#0B1220]">
                          <img
                            src={p.src}
                            alt={p.label}
                            referrerPolicy="no-referrer"
                            className="w-full h-24 object-cover"
                          />
                          <p className="px-2 py-1 text-[10px] font-semibold text-slate-300 text-center truncate">
                            {p.label}
                          </p>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {(selectedTx.extensionHistory?.length || 0) > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-white">Riwayat Perpanjangan Sewa</h4>
                  <div className="rounded-xl border border-sky-400/20 divide-y divide-white/10 text-xs">
                    {selectedTx.extensionHistory.map((ex) => {
                      const extTotal = (Number(ex.nominal) || 0) + (Number(ex.biayaLain) || 0);
                      return (
                        <div key={ex.id} className="p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p>
                              <strong className="font-mono">{ex.childInvoiceNumber}</strong> (+{ex.durasiHariTambahan} hr, s.d.{' '}
                              {formatDateId(ex.tanggalJatuhTempoBaru)})
                            </p>
                            {ex.metodePembayaran && (
                              <p className="text-[11px] text-slate-400">
                                Metode: <strong className="text-slate-100">{ex.metodePembayaran}</strong>
                                {(Number(ex.biayaLain) || 0) > 0
                                  ? ` · Biaya Lain: ${formatRupiah(Number(ex.biayaLain))}${
                                      ex.catatanBiayaLain ? ` (${ex.catatanBiayaLain})` : ''
                                    }`
                                  : ''}
                                {ex.catatan ? ` · ${ex.catatan}` : ''}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {ex.buktiFoto && (
                              <img
                                src={ex.buktiFoto}
                                alt="Bukti perpanjangan"
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-cover border border-sky-400/20"
                              />
                            )}
                            <span className="font-mono font-bold text-cyan-300">{formatRupiah(extTotal)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-sky-400/20 bg-[#0B1220] flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setDeletingTx(selectedTx)}
                className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-rose-300 hover:bg-rose-500/20 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Hapus
              </button>
              <button
                type="button"
                disabled={selectedTx.statusPenyewaan === 'Dibatalkan'}
                onClick={() => openEditTx(selectedTx)}
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)] disabled:opacity-50"
              >
                <Edit3 className="w-4 h-4" />
                Edit Transaksi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Transaction Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveTransaction}
            className="w-full max-w-2xl bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  {editingTxId ? `Edit ${nomorInvoice}` : `Transaksi Sewa Baru (${nomorInvoice})`}
                </h3>
                <p className="text-xs text-slate-400">Hanya unit berstatus Tersedia yang dapat dipilih</p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {conversionNotice && (
                <div className="rounded-2xl bg-sky-500/15 border border-sky-400/30 p-3.5 space-y-2 text-xs text-white">
                  <p className="font-bold text-cyan-300">
                    Konversi dari Quotation {sourceQuotationNumber}
                  </p>
                  <p className="text-slate-200 leading-relaxed">{conversionNotice}</p>
                  {pendingQuotationCustomer && !customerId && user && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const normWa = normalizeIndonesianPhone(pendingQuotationCustomer.noWa || '');
                          const existing = data.customers.find(
                            (c) =>
                              (normWa &&
                                (normalizeIndonesianPhone(c.noWa || '') === normWa ||
                                  normalizeIndonesianPhone(c.noHp || '') === normWa)) ||
                              toUpperText(c.nama) ===
                                toUpperText(
                                  pendingQuotationCustomer.namaPic ||
                                    pendingQuotationCustomer.namaPerusahaan
                                )
                          );
                          if (existing) {
                            setCustomerId(existing.id);
                            setPendingQuotationCustomer(null);
                            notify('Pelanggan sudah ada di database dan langsung dipilih (tanpa duplikasi).', 'info');
                            return;
                          }
                          const newCust: Customer = {
                            id: generateId('cust'),
                            userId: user.uid,
                            kodePelanggan: generateCustomerCode(data.customers.map((c) => c.kodePelanggan)),
                            nik: '',
                            nama: toUpperText(
                              pendingQuotationCustomer.namaPic || pendingQuotationCustomer.namaPerusahaan
                            ),
                            noHp: normWa,
                            noWa: normWa,
                            tempatLahir: '',
                            tanggalLahir: '',
                            jenisKelamin: '',
                            alamatKtp: toUpperText(pendingQuotationCustomer.alamatPelanggan),
                            rtRw: '',
                            kelurahanDesa: '',
                            kecamatan: '',
                            kabupatenKota: '',
                            provinsi: '',
                            agama: '',
                            statusPerkawinan: '',
                            pekerjaan: '',
                            kewarganegaraan: 'WNI',
                            berlakuHingga: 'SEUMUR HIDUP',
                            lokasiPenggunaanDefault: toUpperText(pendingQuotationCustomer.alamatPelanggan),
                            namaUsaha: toUpperText(pendingQuotationCustomer.namaPerusahaan),
                            googleMapsUrl: '',
                            fotoKtpDepan: '',
                            fotoKtpBelakang: '',
                            fotoPelanggan: '',
                            fotoLokasiFreezer: '',
                            fotoLokasiDepan: '',
                            catatan: `KONVERSI QUOTATION ${pendingQuotationCustomer.nomorQuotation}`,
                          };
                          await upsertRecord('customers', newCust);
                          setCustomerId(newCust.id);
                          setPendingQuotationCustomer(null);
                          notify('Pelanggan baru tersimpan sekali ke database & langsung dipilih.', 'success');
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Gagal membuat data pelanggan.', 'error');
                        }
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-[#0284C7] text-white text-xs font-semibold cursor-pointer"
                    >
                      Daftarkan Pelanggan "{pendingQuotationCustomer.namaPerusahaan || pendingQuotationCustomer.namaPic}"
                    </button>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Nomor Invoice</label>
                  <input
                    readOnly
                    value={nomorInvoice}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/20 bg-[#0B1220] text-sm font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Pelanggan *</label>
                  <select
                    required
                    value={customerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setCustomerId(nextId);
                      const c = data.customers.find((x) => x.id === nextId);
                      if (c) {
                        const defaultLat = c.lokasiPenggunaanLat ?? c.gpsLat ?? null;
                        const defaultLng = c.lokasiPenggunaanLng ?? c.gpsLng ?? null;
                        const defaultMapsUrl =
                          c.lokasiPenggunaanMapsUrl ||
                          c.googleMapsUrl ||
                          buildGoogleMapsUrl(defaultLat, defaultLng);
                        const nextAddr = (c.lokasiPenggunaanDefault || c.alamatKtp || '').trim();
                        const hasManualLocation =
                          manualTxLocEditedRef.current ||
                          lokasiPenggunaan.trim() !== '' ||
                          txGpsLat !== null ||
                          txGpsLng !== null;

                        if (hasManualLocation && (nextAddr || defaultLat !== null)) {
                          setPendingCustomerLocConfirm({
                            customerName: c.nama,
                            addr: nextAddr,
                            lat: defaultLat,
                            lng: defaultLng,
                            mapsUrl: defaultMapsUrl,
                            isDefaultUsageLoc: c.lokasiPenggunaanLat != null,
                          });
                        } else {
                          setPendingCustomerLocConfirm(null);
                          setLokasiPenggunaan(nextAddr);
                          setTxGpsLat(defaultLat);
                          setTxGpsLng(defaultLng);
                          setTxGoogleMapsUrl(defaultMapsUrl);
                          setTxPinStatus(
                            defaultLat != null
                              ? c.lokasiPenggunaanLat != null
                                ? 'Titik awal dari Lokasi Penggunaan Freezer Default pelanggan. Geser pin jika lokasi pemasangan berbeda.'
                                : 'Titik awal dari data pelanggan. Geser pin jika lokasi pemasangan berbeda.'
                              : ''
                          );
                        }
                      } else {
                        setPendingCustomerLocConfirm(null);
                      }
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm bg-[#131F35]"
                  >
                    <option value="">-- Pilih Pelanggan --</option>
                    {data.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nama} ({c.kodePelanggan})
                      </option>
                    ))}
                  </select>
                </div>

                {customerId && (() => {
                  const chosenCust = data.customers.find((c) => c.id === customerId);
                  if (!chosenCust) return null;
                  return chosenCust.customerSignature ? (
                    <div className="sm:col-span-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-emerald-200">
                          Tanda Tangan Digital Pelanggan Tersimpan
                        </p>
                        <p className="text-[11px] text-emerald-300">
                          Otomatis tersemat ke transaksi, Invoice PDF, dan Surat Perjanjian Sewa.
                        </p>
                      </div>
                      <img
                        src={chosenCust.customerSignature}
                        alt={`TTD ${chosenCust.nama}`}
                        className="h-10 w-auto rounded bg-white border border-emerald-200 px-1.5 object-contain shrink-0"
                      />
                    </div>
                  ) : (
                    <div className="sm:col-span-2 rounded-xl border border-sky-400/20 bg-[#0B1220] px-3.5 py-2 text-[11px] text-slate-300">
                      Pelanggan ini belum memiliki tanda tangan digital di profilnya (Anda tetap dapat menambahkan di menu Data Pelanggan atau tombol Tanda Tangan setelah transaksi dibuat).
                    </div>
                  );
                })()}

                {pendingCustomerLocConfirm && (
                  <div className="sm:col-span-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold">
                        Pelanggan {pendingCustomerLocConfirm.customerName} memiliki lokasi tersimpan
                      </p>
                      <p className="text-[11px] text-amber-200 truncate">
                        Alamat &amp; titik lokasi yang sudah Anda isi dipertahankan. Terapkan lokasi pelanggan: &ldquo;{pendingCustomerLocConfirm.addr || 'Koordinat GPS'}&rdquo;?
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const p = pendingCustomerLocConfirm;
                          manualTxLocEditedRef.current = false;
                          if (p.addr) setLokasiPenggunaan(p.addr);
                          setTxGpsLat(p.lat);
                          setTxGpsLng(p.lng);
                          setTxGoogleMapsUrl(p.mapsUrl);
                          setTxPinStatus(
                            p.lat != null
                              ? p.isDefaultUsageLoc
                                ? 'Titik lokasi diterapkan dari Lokasi Penggunaan Freezer Default pelanggan.'
                                : 'Titik lokasi diterapkan dari data pelanggan.'
                              : ''
                          );
                          setPendingCustomerLocConfirm(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 text-white font-semibold"
                      >
                        Terapkan Lokasi Pelanggan
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingCustomerLocConfirm(null)}
                        className="px-3 py-1.5 rounded-lg border border-amber-400/35 bg-[#131F35] text-amber-200 font-semibold"
                      >
                        Pertahankan Manual
                      </button>
                    </div>
                  </div>
                )}

                <div className="sm:col-span-2 rounded-xl border border-sky-400/20 bg-[#0B1220] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label className="block text-xs font-bold text-white">
                        Lokasi Penggunaan Freezer (OpenStreetMap &amp; Draggable Marker)
                      </label>
                      <p className="text-[11px] text-slate-400">
                        {txPinStatus ||
                          'Ketik alamat secara bebas, pilih saran peta jika perlu, atau geser marker. Teks manual tidak akan ditimpa tanpa konfirmasi.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={txGeoBusy}
                      onClick={handleGeocodeTxAddress}
                      className="min-h-[36px] px-3 rounded-lg border border-cyan-400/45 bg-cyan-500/15 text-cyan-300 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-sky-500/20 disabled:opacity-60"
                    >
                      {txGeoBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crosshair className="w-3.5 h-3.5" />
                      )}
                      Cari dari Alamat
                    </button>
                  </div>

                  {pendingTxGeoConfirm && (
                    <div className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Titik koordinat baru ditemukan ({pendingTxGeoConfirm.lat.toFixed(6)}, {pendingTxGeoConfirm.lng.toFixed(6)}). Ganti koordinat yang sudah ada?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = pendingTxGeoConfirm;
                            setTxGpsLat(next.lat);
                            setTxGpsLng(next.lng);
                            setTxGoogleMapsUrl(next.googleMapsUrl);
                            setPendingTxGeoConfirm(null);
                            setTxPinStatus('Koordinat baru dari alamat diterapkan.');
                          }}
                          className="px-2.5 py-1 rounded bg-amber-500 text-white font-semibold"
                        >
                          Terapkan Titik Baru
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingTxGeoConfirm(null)}
                          className="px-2.5 py-1 rounded border border-amber-400/35 bg-[#131F35] text-amber-200 font-semibold"
                        >
                          Pertahankan Manual
                        </button>
                      </div>
                    </div>
                  )}

                  <GoogleMapPicker
                    showSearch
                    reverseGeocodeOnMove
                    addressText={lokasiPenggunaan}
                    onAddressInputChange={(val) => {
                      manualTxLocEditedRef.current = true;
                      setLokasiPenggunaan(val);
                    }}
                    lat={txGpsLat}
                    lng={txGpsLng}
                    heightClass="h-[230px] sm:h-[260px]"
                    markerLabel="Geser marker untuk lokasi pemasangan freezer yang akurat"
                    searchPlaceholder="Ketik manual atau cari alamat lokasi pemasangan..."
                    helperText="Ketik alamat secara manual atau geser pin di peta. Saran alamat hanya diterapkan jika Anda mengonfirmasinya."
                    onSelectLocation={({ lat, lng, googleMapsUrl, formattedAddress, source }) => {
                      manualTxLocEditedRef.current = true;
                      setPendingTxGeoConfirm(null);
                      setTxGpsLat(lat);
                      setTxGpsLng(lng);
                      setTxGoogleMapsUrl(googleMapsUrl);
                      if (formattedAddress) {
                        setLokasiPenggunaan(formattedAddress.trim());
                      }
                      setTxPinStatus(
                        source === 'marker-drag'
                          ? formattedAddress
                            ? 'Alamat & koordinat dikonfirmasi dari posisi marker.'
                            : 'Marker digeser — koordinat diperbarui, alamat manual dipertahankan.'
                          : source === 'search'
                            ? 'Lokasi dipilih dari pencarian OpenStreetMap. Geser marker jika perlu penyesuaian.'
                            : source === 'gps'
                              ? formattedAddress
                                ? 'Alamat & koordinat dikonfirmasi dari GPS perangkat.'
                                : 'Koordinat diambil dari GPS perangkat. Alamat manual dipertahankan.'
                              : formattedAddress
                                ? 'Alamat & koordinat dikonfirmasi dari titik peta.'
                                : 'Koordinat dipilih manual di peta.'
                      );
                    }}
                  />

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Latitude (Manual / Pin)
                      </label>
                      <DecimalInput
                        value={txGpsLat}
                        onChange={(nextLat) => {
                          manualTxLocEditedRef.current = true;
                          setPendingTxGeoConfirm(null);
                          setTxGpsLat(nextLat);
                          setTxGoogleMapsUrl(buildGoogleMapsUrl(nextLat, txGpsLng));
                        }}
                        placeholder="-7.566600"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Longitude (Manual / Pin)
                      </label>
                      <DecimalInput
                        value={txGpsLng}
                        onChange={(nextLng) => {
                          manualTxLocEditedRef.current = true;
                          setPendingTxGeoConfirm(null);
                          setTxGpsLng(nextLng);
                          setTxGoogleMapsUrl(buildGoogleMapsUrl(txGpsLat, nextLng));
                        }}
                        placeholder="110.816700"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Tanggal Mulai</label>
                  <input
                    type="date"
                    value={tanggalMulai}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setTanggalMulai(nextStart);
                      const activeDays = Number(durasiHari) > 0 ? Number(durasiHari) : 30;
                      const end = addDaysIso(nextStart, activeDays);
                      if (!manualEndDateEditedRef.current) setTanggalAkhir(end);
                      if (!manualDueDateEditedRef.current) setTanggalJatuhTempo(end);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Durasi (Hari)</label>
                  <NominalInput
                    min={1}
                    value={durasiHari}
                    onChange={(d) => {
                      setDurasiHari(d);
                      if (d > 0) {
                        const end = addDaysIso(tanggalMulai, d);
                        if (!manualEndDateEditedRef.current) setTanggalAkhir(end);
                        if (!manualDueDateEditedRef.current) setTanggalJatuhTempo(end);
                      }
                    }}
                    placeholder="30"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Tanggal Akhir</label>
                    {manualEndDateEditedRef.current && (
                      <button
                        type="button"
                        onClick={() => {
                          const activeDays = Number(durasiHari) > 0 ? Number(durasiHari) : 30;
                          manualEndDateEditedRef.current = false;
                          setTanggalAkhir(addDaysIso(tanggalMulai, activeDays));
                        }}
                        className="text-[11px] font-semibold text-cyan-300 hover:underline"
                      >
                        Sesuaikan dgn durasi
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={tanggalAkhir}
                    onChange={(e) => {
                      manualEndDateEditedRef.current = true;
                      setTanggalAkhir(e.target.value);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Tanggal Jatuh Tempo</label>
                    {manualDueDateEditedRef.current && (
                      <button
                        type="button"
                        onClick={() => {
                          const activeDays = Number(durasiHari) > 0 ? Number(durasiHari) : 30;
                          manualDueDateEditedRef.current = false;
                          setTanggalJatuhTempo(addDaysIso(tanggalMulai, activeDays));
                        }}
                        className="text-[11px] font-semibold text-cyan-300 hover:underline"
                      >
                        Sesuaikan dgn durasi
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={tanggalJatuhTempo}
                    onChange={(e) => {
                      manualDueDateEditedRef.current = true;
                      setTanggalJatuhTempo(e.target.value);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>
              </div>

              {/* Multi-Unit Picker (Strictly statusUnit === 'Tersedia') */}
              <div className="pt-4 border-t border-sky-400/20 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-white">
                    Unit Freezer dalam Transaksi ({selectedUnits.length})
                  </h4>
                  <select
                    value=""
                    onChange={(e) => handleAddUnitToTx(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-cyan-400/45 text-xs font-semibold text-cyan-300 bg-sky-500/12"
                  >
                    <option value="">+ Tambah Unit Tersedia ({availableUnitEntries.length})</option>
                    {availableUnitEntries.map(({ unit: u, availability }) => {
                      const nextBooking = availability.upcomingBookings[0];
                      const bookingHint = nextBooking
                        ? ` · Jadwal Lain: ${formatDateId(nextBooking.tanggalMulai)}–${formatDateId(nextBooking.tanggalJatuhTempo || nextBooking.tanggalAkhir)}`
                        : '';
                      return (
                        <option key={u.id} value={u.id}>
                          {u.kodeUnit} — {u.namaUnit} ({u.kapasitasLiter}L){bookingHint}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {selectedUnits.length === 0 ? (
                  <p className="text-xs text-slate-400 rounded-xl border border-dashed border-sky-400/20 p-4 text-center">
                    Pilih minimal satu unit freezer berstatus <strong>Tersedia</strong> dari daftar di atas.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {selectedUnits.map((u, idx) => (
                      <div key={u.id} className="rounded-xl border border-sky-400/20 p-3.5 bg-[#0B1220] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-100">
                            <span className="font-mono text-cyan-300">{u.kodeUnit}</span> · {u.namaUnit}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedUnits((prev) => prev.filter((x) => x.id !== u.id))}
                            className="text-xs font-semibold text-rose-300 hover:underline"
                          >
                            Hapus
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Program Sewa</label>
                            <select
                              value={u.programSewa}
                              onChange={(e) => {
                                const prog = e.target.value as RentalProgram;
                                setSelectedUnits((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, programSewa: prog } : item))
                                );
                              }}
                              className="w-full min-h-[40px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs"
                            >
                              <option value="Sewa Reguler">Sewa Reguler</option>
                              <option value="Sewa Hak Milik">Sewa Hak Milik</option>
                            </select>
                          </div>

                          {u.programSewa === 'Sewa Hak Milik' && (
                            <>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Periode SHM (Bulan)
                                </label>
                                <select
                                  value={u.periodeHakMilikBulan}
                                  onChange={(e) => {
                                    const nextPeriode = Number(e.target.value);
                                    setSelectedUnits((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              periodeHakMilikBulan: nextPeriode,
                                              pembayaranKe: Math.min(
                                                nextPeriode,
                                                Math.max(1, Number(item.pembayaranKe) || 1)
                                              ),
                                            }
                                          : item
                                      )
                                    );
                                  }}
                                  className="w-full min-h-[40px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                                >
                                  {HAK_MILIK_PERIODS.map((m) => (
                                    <option key={m} value={m}>
                                      {m} Bulan
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Pembayaran Ke-
                                </label>
                                <NominalInput
                                  min={1}
                                  max={u.periodeHakMilikBulan}
                                  value={u.pembayaranKe}
                                  onChange={(val) =>
                                    setSelectedUnits((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, pembayaranKe: val } : item
                                      )
                                    )
                                  }
                                  placeholder="1"
                                  className="w-full min-h-[40px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                                />
                              </div>
                            </>
                          )}

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                              Harga Sewa Unit (Rp)
                            </label>
                            <NominalInput
                              value={u.hargaSewa}
                              onChange={(val) =>
                                setSelectedUnits((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, hargaSewa: val } : item
                                  )
                                )
                              }
                              placeholder="0"
                              className="w-full min-h-[40px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Costs, Other Fees, Notes & Officer */}
              <div className="pt-4 border-t border-sky-400/20 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Ongkir (Rp)</label>
                  <NominalInput
                    value={ongkir}
                    onChange={setOngkir}
                    placeholder="0"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Deposit (Rp)</label>
                  <NominalInput
                    value={deposit}
                    onChange={setDeposit}
                    placeholder="0"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Biaya Lain (Rp)</label>
                  <NominalInput
                    value={biayaLain}
                    onChange={setBiayaLain}
                    placeholder="0"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Diskon (Rp)</label>
                  <NominalInput
                    value={diskon}
                    onChange={setDiskon}
                    placeholder="0"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-100 mb-1">
                    Catatan Biaya Lain
                  </label>
                  <input
                    value={catatanBiayaLain}
                    onChange={(e) => setCatatanBiayaLain(e.target.value)}
                    placeholder="MIS. BIAYA PASANG RAK, KABEL EXTENSION, ATAU BIAYA TAMBAHAN LAINNYA"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Status Penyewaan</label>
                  <select
                    value={statusPenyewaan}
                    onChange={(e) => setStatusPenyewaan(e.target.value as RentalStatus)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm bg-[#131F35]"
                  >
                    {RENTAL_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Metode Pembayaran</label>
                  <select
                    value={metodePembayaran}
                    onChange={(e) => setMetodePembayaran(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm bg-[#131F35]"
                  >
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Tunai">Tunai</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-100 mb-1">
                    Catatan Transaksi
                  </label>
                  <textarea
                    rows={2}
                    value={catatan}
                    onChange={(e) => setCatatan(e.target.value)}
                    placeholder="CATATAN TAMBAHAN UNTUK TRANSAKSI SEWA INI..."
                    className="w-full p-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>
              </div>

              {/* Lampiran Galeri Foto Dokumentasi */}
              <div className="pt-4 border-t border-sky-400/20 space-y-2">
                <div>
                  <h4 className="text-xs font-bold text-white">Lampiran Galeri Foto Dokumentasi</h4>
                  <p className="text-[11px] text-slate-400">
                    Foto KTP pelanggan, unit freezer, dan depan lokasi otomatis dilampirkan pada PDF Invoice &amp; Surat Perjanjian Sewa.
                  </p>
                </div>
                <PhotoUploader
                  labels={['Foto Serah Terima Unit', 'Foto Unit Freezer', 'Foto Depan Lokasi']}
                  values={txDocPhotos}
                  onChange={setTxDocPhotos}
                  entityType="transaction"
                  entityId={editingTxId || nomorInvoice}
                  maxBytes={140000}
                />
              </div>

              {/* Grand Total Bar */}
              <div className="rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-sky-200">Total Tagihan Otomatis</p>
                  <p className="text-[11px] text-slate-300">
                    Subtotal {formatRupiah(subtotalSewa)} + Ongkir + Deposit + Biaya Lain - Diskon
                  </p>
                </div>
                <p className="text-xl font-extrabold font-mono tabular-nums">{formatRupiah(totalTagihan)}</p>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-sky-400/20 bg-[#0B1220] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[44px] px-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm font-semibold text-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-sm font-semibold inline-flex items-center gap-2 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)] disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Transaksi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Proof & Partial Per-Unit Allocation Modal */}
      {showPaymentModal && selectedTx && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSavePaymentAllocation}
            className="w-full max-w-lg bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-100">Catat Pembayaran &amp; Alokasi Unit</h3>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Tanggal Bayar</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Metode</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 text-sm bg-[#131F35]"
                  >
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Tunai">Tunai</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-white">
                  Alokasi Pembayaran per Unit &amp; Biaya Tambahan
                </label>
                {(() => {
                  const payState = computePaymentModalState({
                    transaction: selectedTx,
                    items: selectedTxItems,
                  });
                  const nonUnitParts = [
                    Number(selectedTx.ongkir || 0) > 0
                      ? `Ongkir ${formatRupiah(Number(selectedTx.ongkir))}`
                      : '',
                    Number(selectedTx.deposit || 0) > 0
                      ? `Deposit ${formatRupiah(Number(selectedTx.deposit))}`
                      : '',
                    Number(selectedTx.biayaLain || 0) > 0
                      ? `Biaya Lain ${formatRupiah(Number(selectedTx.biayaLain))}${
                          selectedTx.catatanBiayaLain ? ` (${selectedTx.catatanBiayaLain})` : ''
                        }`
                      : '',
                    Number(selectedTx.diskon || 0) > 0
                      ? `Diskon -${formatRupiah(Number(selectedTx.diskon))}`
                      : '',
                  ].filter(Boolean);
                  const totalBayarUnit = selectedTxItems.reduce(
                    (sum, it) => sum + (Number(unitAllocations[it.id]) || 0),
                    0
                  );
                  const totalBayarIni = totalBayarUnit + (Number(nonUnitAllocation) || 0);
                  const totalSebelumnya = Number(selectedTx.totalDibayar) || 0;
                  const totalTagihanNum = Number(selectedTx.totalTagihan) || 0;
                  const maksBayar = Math.max(0, totalTagihanNum - totalSebelumnya);
                  const isOverLimit = totalBayarIni > maksBayar;
                  const totalTerbayarBaru = Math.min(totalTagihanNum, totalSebelumnya + totalBayarIni);
                  const sisaBaru = Math.max(0, totalTagihanNum - totalTerbayarBaru);
                  const rawNonUnitDisplay =
                    nonUnitAllocationInput !== undefined
                      ? nonUnitAllocationInput
                      : nonUnitAllocation > 0
                        ? String(nonUnitAllocation)
                        : '';

                  return (
                    <>
                      <div className="rounded-xl bg-sky-500/15 border border-sky-400/30 p-3 text-[11px] space-y-1">
                        <div className="flex justify-between font-mono tabular-nums">
                          <span className="font-sans text-slate-300">Total Tagihan Transaksi</span>
                          <strong className="text-white">{formatRupiah(totalTagihanNum)}</strong>
                        </div>
                        <div className="flex justify-between font-mono tabular-nums">
                          <span className="font-sans text-slate-300">
                            Subtotal Unit ({selectedTxItems.length} unit)
                          </span>
                          <span className="text-slate-100">{formatRupiah(Number(selectedTx.subtotalSewa) || 0)}</span>
                        </div>
                        {nonUnitParts.length > 0 && (
                          <div className="text-slate-300 font-sans pt-0.5">
                            Komponen Non-Unit: <strong className="text-slate-100">{nonUnitParts.join(' · ')}</strong>
                          </div>
                        )}
                      </div>

                      {selectedTxItems.map((it) => {
                        const rawDisplay =
                          unitAllocationInputs[it.id] !== undefined
                            ? unitAllocationInputs[it.id]
                            : unitAllocations[it.id] > 0
                              ? String(unitAllocations[it.id])
                              : '';
                        return (
                          <div key={it.id} className="rounded-xl border border-sky-400/20 p-3 flex items-center justify-between gap-3">
                            <div className="min-w-0 text-xs">
                              <p className="font-bold text-slate-100 truncate">{it.kodeUnit} · {it.namaUnit}</p>
                              <p className="text-slate-400">
                                Tagihan {formatRupiah(Number(it.hargaSewa) || 0)} · Terbayar {formatRupiah(Number(it.dibayarAlokasi) || 0)}
                              </p>
                            </div>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              placeholder="0"
                              value={rawDisplay}
                              onChange={(e) => {
                                const { display, value } = parseNominalInput(e.target.value);
                                setUnitAllocationInputs((prev) => ({
                                  ...prev,
                                  [it.id]: display,
                                }));
                                setUnitAllocations((prev) => ({
                                  ...prev,
                                  [it.id]: value,
                                }));
                              }}
                              onBlur={() => {
                                const currentNum = Number(unitAllocations[it.id]) || 0;
                                setUnitAllocations((prev) => ({ ...prev, [it.id]: currentNum }));
                                setUnitAllocationInputs((prev) => ({
                                  ...prev,
                                  [it.id]: currentNum > 0 ? String(currentNum) : '',
                                }));
                              }}
                              className="w-32 min-h-[40px] px-2.5 rounded-lg border border-sky-400/25 text-xs font-mono text-right"
                            />
                          </div>
                        );
                      })}

                      {(payState.hasNonUnitCosts || nonUnitAllocation > 0) && (
                        <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-3 flex items-center justify-between gap-3">
                          <div className="min-w-0 text-xs">
                            <p className="font-bold text-white">
                              Biaya Tambahan (Ongkir / Deposit / Biaya Lain)
                            </p>
                            <p className="text-slate-300">
                              {nonUnitParts.join(' · ')}
                              {payState.nonUnitRemaining > 0
                                ? ` · Sisa belum terbayar: ${formatRupiah(payState.nonUnitRemaining)}`
                                : ''}
                            </p>
                          </div>
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            placeholder="0"
                            value={rawNonUnitDisplay}
                            onChange={(e) => {
                              const { display, value } = parseNominalInput(e.target.value);
                              setNonUnitAllocationInput(display);
                              setNonUnitAllocation(value);
                            }}
                            onBlur={() => {
                              const currentNum = Number(nonUnitAllocation) || 0;
                              setNonUnitAllocation(currentNum);
                              setNonUnitAllocationInput(currentNum > 0 ? String(currentNum) : '');
                            }}
                            className="w-32 min-h-[40px] px-2.5 rounded-lg border border-sky-400/35 bg-[#131F35] text-xs font-mono text-right"
                          />
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="rounded-xl bg-[#0B1220] border border-sky-400/20 p-3 text-xs space-y-1 font-mono tabular-nums">
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-300">Batas Maksimal Sampai Lunas</span>
                            <strong className="text-slate-100">{formatRupiah(maksBayar)}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-300">Nominal Pembayaran Ini</span>
                            <strong className={isOverLimit ? 'text-rose-300' : 'text-cyan-300'}>
                              {formatRupiah(totalBayarIni)}
                            </strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-300">Total Terbayar Setelah Simpan</span>
                            <strong className="text-emerald-300">{formatRupiah(totalTerbayarBaru)}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-300">Sisa Tagihan</span>
                            <strong className={sisaBaru > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                              {formatRupiah(sisaBaru)}
                            </strong>
                          </div>
                        </div>
                        {isOverLimit && (
                          <p className="text-[11px] font-semibold text-rose-300">
                            Nominal melebihi sisa tagihan. Kurangi alokasi agar total maksimal {formatRupiah(maksBayar)} (Lunas).
                          </p>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              <PhotoUploader
                labels={['Bukti Transfer / Kwitansi']}
                values={payProofPhoto}
                onChange={setPayProofPhoto}
                entityType="payment_proof"
                entityId={selectedTx.id}
              />

              <div>
                <label className="block text-xs font-semibold mb-1">Catatan Pembayaran</label>
                <input
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Mis. DP 50% via BCA"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 text-sm"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-sky-400/20 flex justify-end gap-2">
              <button
                type="button"
                disabled={savingPayment}
                onClick={() => setShowPaymentModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-sky-400/25 text-sm font-semibold disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={
                  savingPayment ||
                  (() => {
                    const totalBayarUnit = selectedTxItems.reduce(
                      (sum, it) => sum + (Number(unitAllocations[it.id]) || 0),
                      0
                    );
                    const totalBayarIni = totalBayarUnit + (Number(nonUnitAllocation) || 0);
                    const maksBayar = Math.max(
                      0,
                      (Number(selectedTx.totalTagihan) || 0) - (Number(selectedTx.totalDibayar) || 0)
                    );
                    return totalBayarIni <= 0 || totalBayarIni > maksBayar;
                  })()
                }
                className="min-h-[44px] px-5 rounded-xl bg-[#10B981] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              >
                {savingPayment && <Loader2 className="w-4 h-4 animate-spin" />}
                {savingPayment ? 'Menyimpan...' : 'Simpan Pembayaran'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Digital Signatures Modal */}
      {showSigModal && selectedTx && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-lg bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-100">Tanda Tangan Digital Transaksi</h3>
              <button
                type="button"
                onClick={() => setShowSigModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <SignaturePad
                label={`Tanda Tangan Pelanggan (${selectedTx.customerNama})`}
                value={sigCustomer}
                onChange={setSigCustomer}
              />
              <div className="rounded-xl border border-sky-400/20 bg-[#0B1220] p-3 text-xs">
                <p className="font-semibold text-slate-100">
                  Snapshot TTD Permanen Petugas ({settings.officerName?.trim() || selectedTx.namaPetugas || 'Belum diatur'})
                </p>
                {settings.officerSignature ? (
                  <img
                    src={settings.officerSignature}
                    alt="Tanda tangan petugas"
                    className="mt-2 h-14 object-contain bg-white rounded-lg border border-slate-200 px-2"
                  />
                ) : (
                  <p className="text-slate-400 mt-1">
                    Belum diatur. Atur Nama &amp; TTD permanen Petugas di menu Pengaturan agar otomatis tampil di PDF.
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-sky-400/20 bg-[#0B1220] p-3 text-xs">
                <p className="font-semibold text-slate-100">Snapshot TTD Permanen Owner</p>
                {settings.ownerSignature ? (
                  <img
                    src={settings.ownerSignature}
                    alt="Tanda tangan owner"
                    className="mt-2 h-14 object-contain bg-white rounded-lg border border-slate-200 px-2"
                  />
                ) : (
                  <p className="text-slate-400 mt-1">
                    Belum diatur. Atur TTD permanen Owner di menu Pengaturan agar otomatis tampil di PDF.
                  </p>
                )}
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-sky-400/20 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSigModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-sky-400/25 text-sm font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveSignatures}
                className="min-h-[44px] px-5 rounded-xl bg-[#0284C7] text-white text-sm font-semibold"
              >
                Simpan Tanda Tangan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Extension Modal */}
      {showExtModal && selectedTx && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreateExtension}
            className="w-full max-w-md bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-100">Perpanjangan Sewa</h3>
              <button
                type="button"
                onClick={() => setShowExtModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <p className="text-xs text-slate-300">
                Membuat invoice lanjutan baru dari <strong>{selectedTx.nomorInvoice}</strong> dan memperbarui jatuh tempo serta progres cicilan Sewa Hak Milik.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Tambahan Durasi (Hari)</label>
                  <NominalInput
                    min={1}
                    value={extDays}
                    onChange={setExtDays}
                    placeholder="30"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Nominal Perpanjangan (Rp)</label>
                  <NominalInput
                    value={extNominal}
                    onChange={setExtNominal}
                    placeholder="0"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Biaya Lain (Rp)</label>
                  <NominalInput
                    value={extBiayaLain}
                    onChange={setExtBiayaLain}
                    placeholder="0"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Catatan Biaya Lain</label>
                  <input
                    value={extBiayaLainNote}
                    onChange={(e) => setExtBiayaLainNote(e.target.value)}
                    placeholder="MIS. ONGKIR/SERVIS/LAINNYA"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="text-sky-200">Total Tagihan Perpanjangan</span>
                <strong className="font-mono text-sm">
                  {formatRupiah((Number(extNominal) || 0) + (Number(extBiayaLain) || 0))}
                </strong>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-100 mb-1.5">
                  Metode Pembayaran Perpanjangan
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Transfer', 'Cash', 'QRIS'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setExtPayMethod(method)}
                      className={`min-h-[42px] rounded-xl border text-xs font-bold transition-colors ${
                        extPayMethod === method
                          ? 'border-cyan-400/45 bg-[#0284C7] text-white'
                          : 'border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-slate-200 hover:bg-[#0B1220]'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={extMarkPaid}
                  onChange={(e) => setExtMarkPaid(e.target.checked)}
                />
                Catat pembayaran perpanjangan ini sudah diterima (Lunas)
              </label>

              <PhotoUploader
                labels={['Foto / Galeri Bukti Pembayaran']}
                values={extPayPhoto}
                onChange={setExtPayPhoto}
                entityType="extension_payment"
                entityId={selectedTx.id}
                maxBytes={150000}
              />

              <div>
                <label className="block text-xs font-semibold mb-1">Catatan Perpanjangan</label>
                <textarea
                  rows={2}
                  value={extNote}
                  onChange={(e) => setExtNote(e.target.value)}
                  placeholder="CATATAN PERPANJANGAN BULAN KE-..."
                  className="w-full p-3 rounded-xl border border-sky-400/25 text-sm"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-sky-400/20 bg-[#0B1220] flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowExtModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-sm font-semibold hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)]"
              >
                Buat Perpanjangan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Form Pengembalian Unit Modal ("Unit Kembali") */}
      {showReturnModal && selectedTx && (() => {
        const outcome = SIMPLE_RETURN_OUTCOMES[returnCondition];
        const selectedReturnItem = selectedTxItems.find((i) => i.unitId === returnUnitId);
        const txCustomer = data.customers.find((c) => c.id === selectedTx.customerId);
        const savedCustomerSig = selectedTxSig?.customerSignature || txCustomer?.customerSignature || '';
        const willCompleteTx =
          selectedTxItems.length > 0 &&
          selectedTxItems.every((i) => i.unitId === returnUnitId || returnedUnitIdSet.has(i.unitId));

        return (
          <div
            className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => !savingReturn && setShowReturnModal(false)}
          >
            <form
              onSubmit={handleSubmitUnitReturn}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between shrink-0 bg-gradient-to-r from-[#0D2B59] to-[#0B2046] border border-sky-400/30 text-white">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono text-sky-200 truncate">
                    {selectedTx.nomorInvoice} · {selectedTx.customerNama}
                  </p>
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
                    Form Pengembalian Unit
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={savingReturn}
                  onClick={() => setShowReturnModal(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* Unit & Tanggal */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-100 mb-1">
                      Unit Freezer yang Dikembalikan *
                    </label>
                    <select
                      required
                      value={returnUnitId}
                      onChange={(e) => setReturnUnitId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm bg-[#131F35] font-medium"
                    >
                      <option value="">-- Pilih Unit --</option>
                      {selectedTxItems.map((it) => {
                        const already = returnedUnitIdSet.has(it.unitId);
                        return (
                          <option key={it.id} value={it.unitId} disabled={already}>
                            {it.kodeUnit} — {it.namaUnit}
                            {already ? ' (Sudah Kembali)' : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-100 mb-1">
                      Tanggal Pengembalian
                    </label>
                    <input
                      type="date"
                      value={returnDate}
                      onChange={(e) => setReturnDate(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-100 mb-1">
                      Petugas Penerima
                    </label>
                    <input
                      value={returnOfficerName}
                      onChange={(e) => setReturnOfficerName(e.target.value)}
                      placeholder="NAMA PETUGAS"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                    />
                  </div>
                </div>

                {/* Kondisi Unit: Baik / Rusak / Hilang */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-white">
                    Status Kondisi Unit yang Dikembalikan *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setReturnCondition('Baik')}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        returnCondition === 'Baik'
                          ? 'border-emerald-500 bg-emerald-500/15 shadow-xs'
                          : 'border-sky-400/25 bg-[#0B1220] text-slate-200 hover:border-emerald-400/35'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            returnCondition === 'Baik' ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-sm font-bold text-slate-100">Baik</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                        Masuk ke <strong className="text-emerald-300">Unit Tersedia</strong> (siap disewakan kembali)
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setReturnCondition('Rusak')}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        returnCondition === 'Rusak'
                          ? 'border-amber-500 bg-amber-500/15 shadow-xs'
                          : 'border-sky-400/25 bg-[#0B1220] text-slate-200 hover:border-amber-400/35'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Wrench
                          className={`w-4 h-4 shrink-0 ${
                            returnCondition === 'Rusak' ? 'text-amber-300' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-sm font-bold text-slate-100">Rusak</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                        Masuk ke <strong className="text-amber-300">Unit Maintenance</strong> (tidak bisa disewakan)
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setReturnCondition('Hilang')}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        returnCondition === 'Hilang'
                          ? 'border-red-500 bg-rose-500/15 shadow-xs'
                          : 'border-sky-400/25 bg-[#0B1220] text-slate-200 hover:border-rose-400/40'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 ${
                            returnCondition === 'Hilang' ? 'text-rose-300' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-sm font-bold text-slate-100">Hilang</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                        Masuk ke <strong className="text-rose-300">Unit Hilang</strong> (perlu tindak lanjut)
                      </p>
                    </button>
                  </div>
                </div>

                {/* Keterangan Kondisi Unit */}
                <div>
                  <label className="block text-xs font-bold text-slate-100 mb-1">
                    Keterangan Kondisi Unit{' '}
                    {outcome.noteRequired ? (
                      <span className="text-rose-300">* (Wajib)</span>
                    ) : (
                      <span className="text-slate-400 font-normal">(Opsional)</span>
                    )}
                  </label>
                  <textarea
                    rows={2}
                    value={returnNote}
                    onChange={(e) => setReturnNote(e.target.value)}
                    placeholder={
                      returnCondition === 'Baik'
                        ? 'MIS. DINGIN NORMAL, KERANJANG & KUNCI LENGKAP, BODY MULUS...'
                        : returnCondition === 'Rusak'
                          ? 'JELASKAN KERUSAKAN (MIS. KOMPRESOR TIDAK DINGIN, KARET PINTU SOBEK, BODY PENYOK)...'
                          : 'JELASKAN KRONOLOGI / TINDAK LANJUT UNIT HILANG...'
                    }
                    className="w-full p-3 rounded-xl border border-sky-400/25 text-sm"
                  />
                </div>

                {/* Verifikasi Foto Unit yang Dikembalikan */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-white">
                      Verifikasi Foto Unit yang Dikembalikan{' '}
                      {outcome.photoRequired ? (
                        <span className="text-rose-300">* (Min. 1 foto)</span>
                      ) : (
                        <span className="text-slate-400 font-normal">(Opsional untuk unit hilang)</span>
                      )}
                    </h4>
                  </div>
                  <PhotoUploader
                    labels={[
                      outcome.photoRequired ? 'Foto Utama Unit *' : 'Foto Bukti / Lokasi',
                      'Body / Fisik Unit',
                      'Bagian Dalam / Kelengkapan',
                      'Detail Kerusakan / Lainnya',
                    ]}
                    values={returnPhotos}
                    onChange={setReturnPhotos}
                    entityType="freezer_return"
                    entityId={returnUnitId || selectedTx.id}
                    maxBytes={150000}
                  />
                </div>

                {/* Tanda Tangan Pelanggan */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      Tanda Tangan Pelanggan <span className="text-rose-300">*</span>
                    </span>
                    {savedCustomerSig && !returnCustomerSig && (
                      <button
                        type="button"
                        onClick={() => setReturnCustomerSig(savedCustomerSig)}
                        className="text-[11px] font-semibold text-cyan-300 hover:underline"
                      >
                        Gunakan TTD Pelanggan Tersimpan
                      </button>
                    )}
                  </div>
                  <SignaturePad
                    label={`Tanda Tangan Pelanggan (${selectedTx.customerNama})`}
                    value={returnCustomerSig}
                    onChange={setReturnCustomerSig}
                    height={130}
                  />
                </div>

                {/* Automatic Status Routing Preview */}
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1 ${
                    returnCondition === 'Baik'
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                      : returnCondition === 'Rusak'
                        ? 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                        : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                  }`}
                >
                  <p className="font-bold">Dampak Otomatis Setelah Disimpan:</p>
                  <p>
                    • Unit{' '}
                    <strong className="font-mono">{selectedReturnItem?.kodeUnit || '-'}</strong> → Status{' '}
                    <strong>{outcome.statusUnitBaru}</strong> ({outcome.shortDesc})
                  </p>
                  <p>
                    • Status Transaksi <strong className="font-mono">{selectedTx.nomorInvoice}</strong> →{' '}
                    <strong>
                      {willCompleteTx
                        ? 'Selesai (semua unit telah kembali)'
                        : `${selectedTx.statusPenyewaan} (masih ada sisa unit belum kembali)`}
                    </strong>
                  </p>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-sky-400/20 bg-[#0B1220] flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={savingReturn}
                  onClick={() => setShowReturnModal(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingReturn}
                  className={`min-h-[44px] px-5 rounded-xl text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60 ${
                    returnCondition === 'Baik'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : returnCondition === 'Rusak'
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {savingReturn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  {savingReturn ? 'Menyimpan...' : 'Simpan Unit Kembali'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Inline PDF Preview Modal (Auto-render A4 pages via PDF.js) */}
      <PdfPreviewModal doc={pdfPreviewDoc} onClose={() => setPdfPreviewDoc(null)} />

      <ConfirmDeleteModal
        open={Boolean(deletingTx)}
        title="Hapus Transaksi?"
        itemLabel={
          deletingTx ? `${deletingTx.nomorInvoice} — ${deletingTx.customerNama}` : ''
        }
        description="Transaksi beserta item unit, bukti pembayaran, dan titik peta aktifnya akan dihapus permanen, dan unit freezer terkait otomatis kembali berstatus Tersedia."
        loading={deletingTxLoading}
        onCancel={() => setDeletingTx(null)}
        onConfirm={async () => {
          if (!deletingTx) return;
          setDeletingTxLoading(true);
          try {
            const txIdToDelete = deletingTx.id;
            const txItems = data.transaction_unit_items.filter((i) => i.transactionId === txIdToDelete);
            const txPayments = data.payment_proofs.filter((p) => p.transactionId === txIdToDelete);
            const txAllocations = data.unit_payment_allocations.filter(
              (a) => a.transactionId === txIdToDelete
            );
            const txSignatures = data.transaction_signatures.filter(
              (s) => s.transactionId === txIdToDelete
            );
            const txReturns = data.freezer_returns.filter((r) => r.transactionId === txIdToDelete);

            const affectedUnitIds = Array.from(new Set(txItems.map((i) => i.unitId)));

            // 1. Delete transaction & all linked child records so zero orphaned items/pins remain
            await deleteRecord('transactions', txIdToDelete);
            for (const item of txItems) {
              await deleteRecord('transaction_unit_items', item.id);
            }
            for (const pay of txPayments) {
              await deleteRecord('payment_proofs', pay.id);
            }
            for (const alloc of txAllocations) {
              await deleteRecord('unit_payment_allocations', alloc.id);
            }
            for (const sig of txSignatures) {
              await deleteRecord('transaction_signatures', sig.id);
            }
            for (const ret of txReturns) {
              await deleteRecord('freezer_returns', ret.id);
            }

            // 2. Automatically restore affected freezer units to 'Tersedia' & clear stale GPS
            //    (unless occupied by another active rental transaction today)
            const remainingTransactions = data.transactions.filter((t) => t.id !== txIdToDelete);
            const remainingItems = data.transaction_unit_items.filter(
              (i) => i.transactionId !== txIdToDelete
            );
            const remainingReturns = data.freezer_returns.filter(
              (r) => r.transactionId !== txIdToDelete
            );
            const todayIso = todayIsoDate();

            for (const unitId of affectedUnitIds) {
              const unitDoc = data.freezer_units.find((u) => u.id === unitId);
              if (!unitDoc || NON_RENTABLE_UNIT_STATUSES.has(unitDoc.statusUnit)) continue;

              const restoredUnit = buildUnitUpdateAfterTxChange({
                unit: unitDoc,
                remainingTransactions,
                remainingItems,
                returns: remainingReturns,
                referenceDate: todayIso,
                fallbackIfNoOpenTx: 'Tersedia',
              });

              await upsertRecord('freezer_units', restoredUnit);
            }

            if (selectedTxId === txIdToDelete) {
              setSelectedTxId(null);
            }
            if (editingTxId === txIdToDelete) {
              setShowForm(false);
              setEditingTxId(null);
            }
            notify(
              affectedUnitIds.length > 0
                ? `Transaksi ${deletingTx.nomorInvoice} dihapus. ${affectedUnitIds.length} unit freezer otomatis kembali Tersedia & peta diperbarui.`
                : `Transaksi ${deletingTx.nomorInvoice} berhasil dihapus.`,
              'success'
            );
            setDeletingTx(null);
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Gagal menghapus transaksi.', 'error');
          } finally {
            setDeletingTxLoading(false);
          }
        }}
      />
    </div>
  );
};
