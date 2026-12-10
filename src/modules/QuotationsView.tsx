import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRightCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  MessageCircle,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  QUOTATION_DURATION_OPTIONS,
  QUOTATION_STATUSES,
  UNIT_KINDS,
  type Customer,
  type Quotation,
  type QuotationStatus,
  type QuotationUnitItem,
} from '../types';
import {
  addDaysIso,
  buildWhatsAppLink,
  formatDateId,
  formatRupiah,
  generateCustomerCode,
  generateId,
  normalizeIndonesianPhone,
  toUpperText,
  todayIsoDate,
} from '../utils/format';
import {
  buildQuotationWhatsAppMessage,
  calculateQuotationItemSubtotal,
  calculateQuotationTotals,
  DEFAULT_QUOTATION_TERMS,
  generateQuotationNumber,
  generateQuotationUuid,
  getQuotationStatusMeta,
  isQuotationPastValidDate,
  resolveMasterUnitPriceForDuration,
} from '../utils/quotation';
import { buildQuotationPdfResult } from '../utils/quotationPdf';
import { createPdfBlobUrl } from '../utils/pdfAutoOpen';
import { NominalInput } from '../components/NumericInput';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { PdfPreviewModal, type PdfPreviewDoc } from '../components/PdfPreviewModal';

type FormSectionTab = 'info' | 'items' | 'terms';

function createEmptyUnitItem(defaultDuration = 30): QuotationUnitItem {
  return {
    id: generateId('qitem'),
    unitId: '',
    kodeUnit: '',
    jenisUnit: 'Chest Freezer',
    merek: '',
    tipeModel: '',
    kapasitasLiter: 0,
    jumlahUnit: 1,
    durasiHari: defaultDuration,
    hargaSewaPerUnit: 0,
    diskonItem: 0,
    subtotal: 0,
    manualSubtotalOverride: false,
    catatanItem: '',
  };
}

export const QuotationsView: React.FC = () => {
  const {
    user,
    data,
    settings,
    upsertRecord,
    deleteRecord,
    navIntent,
    clearNavIntent,
    navigateWithIntent,
    notify,
  } = useApp();

  // List filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showDateFilters, setShowDateFilters] = useState(false);

  // Detail modal
  const [detailQuotationId, setDetailQuotationId] = useState<string | null>(null);
  const handledNavIntentRef = useRef<string | null>(null);

  // Form modal state
  const [showForm, setShowForm] = useState(false);
  const [formTab, setFormTab] = useState<FormSectionTab>('info');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Section A: Informasi Quotation
  const [nomorQuotation, setNomorQuotation] = useState('');
  const [tanggalQuotation, setTanggalQuotation] = useState(todayIsoDate());
  const [masaBerlakuHari, setMasaBerlakuHari] = useState(14);
  const [berlakuHingga, setBerlakuHingga] = useState(addDaysIso(todayIsoDate(), 14));
  const [manualExpiryEdited, setManualExpiryEdited] = useState(false);
  const [status, setStatus] = useState<QuotationStatus>('DRAFT');

  // Section B: Informasi Pelanggan
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [namaPerusahaan, setNamaPerusahaan] = useState('');
  const [namaPic, setNamaPic] = useState('');
  const [noWa, setNoWa] = useState('');
  const [alamatPelanggan, setAlamatPelanggan] = useState('');

  // Quick-add new customer inline drawer
  const [showQuickCustomer, setShowQuickCustomer] = useState(false);
  const [quickCustNama, setQuickCustNama] = useState('');
  const [quickCustUsaha, setQuickCustUsaha] = useState('');
  const [quickCustWa, setQuickCustWa] = useState('');
  const [quickCustAlamat, setQuickCustAlamat] = useState('');
  const [savingQuickCust, setSavingQuickCust] = useState(false);

  // Section C: Detail Penawaran Unit
  const [items, setItems] = useState<QuotationUnitItem[]>([createEmptyUnitItem(30)]);

  // Section D: Biaya Tambahan
  const [biayaPengiriman, setBiayaPengiriman] = useState(0);
  const [biayaInstalasi, setBiayaInstalasi] = useState(0);
  const [biayaTambahanLain, setBiayaTambahanLain] = useState(0);
  const [diskonKeseluruhan, setDiskonKeseluruhan] = useState(0);
  const [catatanBiaya, setCatatanBiaya] = useState('');
  const [manualGrandTotalOverride, setManualGrandTotalOverride] = useState(false);
  const [manualGrandTotalValue, setManualGrandTotalValue] = useState(0);

  // Section E: Syarat & Ketentuan
  const [ketentuanPembayaran, setKetentuanPembayaran] = useState(
    DEFAULT_QUOTATION_TERMS.ketentuanPembayaran
  );
  const [ketentuanPengiriman, setKetentuanPengiriman] = useState(
    DEFAULT_QUOTATION_TERMS.ketentuanPengiriman
  );
  const [ketentuanPenggunaan, setKetentuanPenggunaan] = useState(
    DEFAULT_QUOTATION_TERMS.ketentuanPenggunaan
  );
  const [ketentuanPerawatan, setKetentuanPerawatan] = useState(
    DEFAULT_QUOTATION_TERMS.ketentuanPerawatan
  );
  const [ketentuanMasaBerlaku, setKetentuanMasaBerlaku] = useState(
    DEFAULT_QUOTATION_TERMS.ketentuanMasaBerlaku
  );
  const [ketentuanLain, setKetentuanLain] = useState(DEFAULT_QUOTATION_TERMS.ketentuanLain);

  // PDF Preview / Download / WhatsApp busy states
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<PdfPreviewDoc | null>(null);
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [waBusyId, setWaBusyId] = useState<string | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);

  // Delete confirmation modal
  const [deletingQuotation, setDeletingQuotation] = useState<Quotation | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);

  // Handle Navigation Intent (e.g. jump from Dashboard global search)
  useEffect(() => {
    if (!navIntent || navIntent.tab !== 'quotations') return;
    const key = `${navIntent.tab}:${navIntent.entityId || ''}:${navIntent.action || ''}`;
    if (handledNavIntentRef.current === key) return;
    handledNavIntentRef.current = key;
    if (navIntent.entityId) {
      setDetailQuotationId(navIntent.entityId);
    } else if (navIntent.action === 'new') {
      openCreateForm();
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent]);

  // Sorted quotations (newest first)
  const sortedQuotations = useMemo(() => {
    return [...data.quotations].sort((a, b) => {
      const dateDiff = (b.tanggalQuotation || '').localeCompare(a.tanggalQuotation || '');
      if (dateDiff !== 0) return dateDiff;
      return (b.clientCreatedAt || '').localeCompare(a.clientCreatedAt || '');
    });
  }, [data.quotations]);

  // Filtered quotations
  const filteredQuotations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedQuotations.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (dateFrom && (item.tanggalQuotation || '') < dateFrom) return false;
      if (dateTo && (item.tanggalQuotation || '') > dateTo) return false;
      if (q) {
        const haystack = [
          item.nomorQuotation,
          item.namaPerusahaan,
          item.namaPic,
          item.noWa,
          item.alamatPelanggan,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [sortedQuotations, search, statusFilter, dateFrom, dateTo]);

  // Summary KPIs
  const kpiStats = useMemo(() => {
    const total = data.quotations.length;
    const menunggu = data.quotations.filter(
      (q) => q.status === 'DRAFT' || q.status === 'TERKIRIM'
    ).length;
    const disetujui = data.quotations.filter((q) => q.status === 'DISETUJUI').length;
    const nilaiAktif = data.quotations
      .filter((q) => q.status !== 'DITOLAK' && q.status !== 'KADALUWARSA')
      .reduce((sum, q) => sum + Number(q.grandTotal || 0), 0);
    return { total, menunggu, disetujui, nilaiAktif };
  }, [data.quotations]);

  // Live totals inside Form
  const formTotals = useMemo(
    () =>
      calculateQuotationTotals({
        items,
        biayaPengiriman,
        biayaInstalasi,
        biayaTambahanLain,
        diskonKeseluruhan,
        manualGrandTotalOverride,
        manualGrandTotalValue,
      }),
    [
      items,
      biayaPengiriman,
      biayaInstalasi,
      biayaTambahanLain,
      diskonKeseluruhan,
      manualGrandTotalOverride,
      manualGrandTotalValue,
    ]
  );

  // Filtered customer list for dropdown picker
  const matchingCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const list = [...data.customers].sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
    if (!q) return list;
    return list.filter(
      (c) =>
        (c.nama || '').toLowerCase().includes(q) ||
        (c.namaUsaha || '').toLowerCase().includes(q) ||
        (c.noWa || c.noHp || '').toLowerCase().includes(q) ||
        (c.kodePelanggan || '').toLowerCase().includes(q)
    );
  }, [data.customers, customerSearch]);

  // Master units sorted cleanly by kodeUnit
  const sortedMasterUnits = useMemo(
    () => [...data.freezer_units].sort((a, b) => (a.kodeUnit || '').localeCompare(b.kodeUnit || '')),
    [data.freezer_units]
  );

  const detailQuotation = useMemo(
    () => data.quotations.find((q) => q.id === detailQuotationId) || null,
    [data.quotations, detailQuotationId]
  );

  // =========================================================================
  // FORM HELPERS
  // =========================================================================
  const openCreateForm = () => {
    const today = todayIsoDate();
    setEditingId(null);
    setFormTab('info');
    setNomorQuotation(generateQuotationNumber(data.quotations.map((q) => q.nomorQuotation)));
    setTanggalQuotation(today);
    setMasaBerlakuHari(14);
    setBerlakuHingga(addDaysIso(today, 14));
    setManualExpiryEdited(false);
    setStatus('DRAFT');

    setCustomerId('');
    setCustomerSearch('');
    setNamaPerusahaan('');
    setNamaPic('');
    setNoWa('');
    setAlamatPelanggan('');
    setShowQuickCustomer(false);

    setItems([createEmptyUnitItem(30)]);
    setBiayaPengiriman(0);
    setBiayaInstalasi(0);
    setBiayaTambahanLain(0);
    setDiskonKeseluruhan(0);
    setCatatanBiaya('');
    setManualGrandTotalOverride(false);
    setManualGrandTotalValue(0);

    setKetentuanPembayaran(DEFAULT_QUOTATION_TERMS.ketentuanPembayaran);
    setKetentuanPengiriman(DEFAULT_QUOTATION_TERMS.ketentuanPengiriman);
    setKetentuanPenggunaan(DEFAULT_QUOTATION_TERMS.ketentuanPenggunaan);
    setKetentuanPerawatan(DEFAULT_QUOTATION_TERMS.ketentuanPerawatan);
    setKetentuanMasaBerlaku(DEFAULT_QUOTATION_TERMS.ketentuanMasaBerlaku);
    setKetentuanLain(DEFAULT_QUOTATION_TERMS.ketentuanLain);

    setShowForm(true);
  };

  const openEditForm = (q: Quotation) => {
    setEditingId(q.id);
    setFormTab('info');
    setNomorQuotation(q.nomorQuotation);
    setTanggalQuotation(q.tanggalQuotation || todayIsoDate());
    setMasaBerlakuHari(q.masaBerlakuHari || 14);
    setBerlakuHingga(q.berlakuHingga || addDaysIso(q.tanggalQuotation || todayIsoDate(), 14));
    setManualExpiryEdited(true);
    setStatus(q.status || 'DRAFT');

    setCustomerId(q.customerId || '');
    setCustomerSearch('');
    setNamaPerusahaan(q.namaPerusahaan || '');
    setNamaPic(q.namaPic || '');
    setNoWa(q.noWa || '');
    setAlamatPelanggan(q.alamatPelanggan || '');
    setShowQuickCustomer(false);

    setItems(
      q.items && q.items.length > 0
        ? q.items.map((it) => ({ ...it }))
        : [createEmptyUnitItem(30)]
    );
    setBiayaPengiriman(q.biayaPengiriman || 0);
    setBiayaInstalasi(q.biayaInstalasi || 0);
    setBiayaTambahanLain(q.biayaTambahanLain || 0);
    setDiskonKeseluruhan(q.diskonKeseluruhan || 0);
    setCatatanBiaya(q.catatanBiaya || '');
    setManualGrandTotalOverride(Boolean(q.manualGrandTotalOverride));
    setManualGrandTotalValue(q.grandTotal || 0);

    setKetentuanPembayaran(q.ketentuanPembayaran || DEFAULT_QUOTATION_TERMS.ketentuanPembayaran);
    setKetentuanPengiriman(q.ketentuanPengiriman || DEFAULT_QUOTATION_TERMS.ketentuanPengiriman);
    setKetentuanPenggunaan(q.ketentuanPenggunaan || DEFAULT_QUOTATION_TERMS.ketentuanPenggunaan);
    setKetentuanPerawatan(q.ketentuanPerawatan || DEFAULT_QUOTATION_TERMS.ketentuanPerawatan);
    setKetentuanMasaBerlaku(
      q.ketentuanMasaBerlaku || DEFAULT_QUOTATION_TERMS.ketentuanMasaBerlaku
    );
    setKetentuanLain(q.ketentuanLain || DEFAULT_QUOTATION_TERMS.ketentuanLain);

    setDetailQuotationId(null);
    setShowForm(true);
  };

  const handleSelectExistingCustomer = (selectedId: string) => {
    setCustomerId(selectedId);
    if (!selectedId) return;
    const cust = data.customers.find((c) => c.id === selectedId);
    if (!cust) return;
    setNamaPerusahaan(cust.namaUsaha || cust.nama || '');
    setNamaPic(cust.nama || '');
    setNoWa(cust.noWa || cust.noHp || '');
    setAlamatPelanggan(cust.lokasiPenggunaanDefault || cust.alamatKtp || '');
  };

  const handleSaveQuickCustomer = async () => {
    if (!user) return;
    if (!quickCustNama.trim()) {
      notify('Nama PIC / Pelanggan wajib diisi.', 'warning');
      return;
    }
    setSavingQuickCust(true);
    try {
      const normalizedWa = normalizeIndonesianPhone(quickCustWa);
      const newCust: Customer = {
        id: generateId('cust'),
        userId: user.uid,
        kodePelanggan: generateCustomerCode(data.customers.map((c) => c.kodePelanggan)),
        nik: '',
        nama: toUpperText(quickCustNama),
        noHp: normalizedWa,
        noWa: normalizedWa,
        tempatLahir: '',
        tanggalLahir: '',
        jenisKelamin: '',
        alamatKtp: toUpperText(quickCustAlamat),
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
        lokasiPenggunaanDefault: toUpperText(quickCustAlamat),
        namaUsaha: toUpperText(quickCustUsaha || quickCustNama),
        googleMapsUrl: '',
        fotoKtpDepan: '',
        fotoKtpBelakang: '',
        fotoPelanggan: '',
        fotoLokasiFreezer: '',
        fotoLokasiDepan: '',
        catatan: 'DITAMBAHKAN DARI FORM QUOTATION',
      };
      await upsertRecord('customers', newCust);
      setCustomerId(newCust.id);
      setNamaPerusahaan(newCust.namaUsaha);
      setNamaPic(newCust.nama);
      setNoWa(newCust.noWa);
      setAlamatPelanggan(newCust.lokasiPenggunaanDefault);
      setQuickCustNama('');
      setQuickCustUsaha('');
      setQuickCustWa('');
      setQuickCustAlamat('');
      setShowQuickCustomer(false);
      notify('Pelanggan baru tersimpan ke database pelanggan & langsung dipilih.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan pelanggan baru.', 'error');
    } finally {
      setSavingQuickCust(false);
    }
  };

  // Item manipulation
  const updateItem = (itemId: string, updater: (prev: QuotationUnitItem) => QuotationUnitItem) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const next = updater(it);
        return {
          ...next,
          subtotal: calculateQuotationItemSubtotal(next),
        };
      })
    );
  };

  const handleSelectMasterUnitForItem = (itemId: string, masterUnitId: string) => {
    const unit = data.freezer_units.find((u) => u.id === masterUnitId);
    updateItem(itemId, (prev) => {
      if (!unit) {
        return { ...prev, unitId: '', kodeUnit: '' };
      }
      const matchedRate = resolveMasterUnitPriceForDuration(unit, prev.durasiHari || 30);
      return {
        ...prev,
        unitId: unit.id,
        kodeUnit: unit.kodeUnit,
        jenisUnit: unit.jenisUnit || prev.jenisUnit || 'Chest Freezer',
        merek: unit.merek || '',
        tipeModel: unit.model || unit.namaUnit || '',
        kapasitasLiter: Number(unit.kapasitasLiter || unit.kapasitas || 0),
        hargaSewaPerUnit: matchedRate > 0 ? matchedRate : prev.hargaSewaPerUnit,
        manualSubtotalOverride: false,
      };
    });
  };

  const handleDurationChangeForItem = (itemId: string, nextDays: number) => {
    updateItem(itemId, (prev) => {
      const unit = prev.unitId ? data.freezer_units.find((u) => u.id === prev.unitId) : undefined;
      const suggestedRate = unit ? resolveMasterUnitPriceForDuration(unit, nextDays) : 0;
      return {
        ...prev,
        durasiHari: nextDays,
        hargaSewaPerUnit: suggestedRate > 0 ? suggestedRate : prev.hargaSewaPerUnit,
        manualSubtotalOverride: false,
      };
    });
  };

  const handleAddItemRow = () => {
    setItems((prev) => [...prev, createEmptyUnitItem(prev[prev.length - 1]?.durasiHari || 30)]);
  };

  const handleRemoveItemRow = (itemId: string) => {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((it) => it.id !== itemId)));
  };

  // Save Quotation
  const handleSaveQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (!namaPerusahaan.trim() && !namaPic.trim()) {
      setFormTab('info');
      notify('Isi Nama Perusahaan/Usaha atau Nama PIC pelanggan terlebih dahulu.', 'warning');
      return;
    }

    const validItems = items.filter((it) => (it.jenisUnit || it.merek || it.tipeModel).trim());
    if (validItems.length === 0) {
      setFormTab('items');
      notify('Tambahkan minimal 1 item unit freezer pada penawaran.', 'warning');
      return;
    }

    // Ensure unique quotation number across other records
    const cleanNumber = toUpperText(nomorQuotation) || generateQuotationNumber(data.quotations.map((q) => q.nomorQuotation));
    const duplicateNum = data.quotations.find(
      (q) => q.id !== editingId && (q.nomorQuotation || '').trim().toUpperCase() === cleanNumber
    );
    if (duplicateNum) {
      setFormTab('info');
      notify(`Nomor quotation "${cleanNumber}" sudah digunakan. Silakan gunakan nomor unik.`, 'warning');
      return;
    }

    setSaving(true);
    try {
      const existing = editingId ? data.quotations.find((q) => q.id === editingId) : undefined;

      const normalizedItems: QuotationUnitItem[] = validItems.map((it) => {
        const qty = Math.max(1, Number(it.jumlahUnit) || 1);
        const dur = Math.max(1, Number(it.durasiHari) || 30);
        const price = Math.max(0, Number(it.hargaSewaPerUnit) || 0);
        const disc = Math.max(0, Number(it.diskonItem) || 0);
        const nextItem: QuotationUnitItem = {
          id: it.id || generateId('qitem'),
          unitId: it.unitId || '',
          kodeUnit: toUpperText(it.kodeUnit),
          jenisUnit: toUpperText(it.jenisUnit || 'CHEST FREEZER'),
          merek: toUpperText(it.merek),
          tipeModel: toUpperText(it.tipeModel),
          kapasitasLiter: Math.max(0, Number(it.kapasitasLiter) || 0),
          jumlahUnit: qty,
          durasiHari: dur,
          hargaSewaPerUnit: price,
          diskonItem: disc,
          subtotal: 0,
          manualSubtotalOverride: Boolean(it.manualSubtotalOverride),
          catatanItem: toUpperText(it.catatanItem),
        };
        nextItem.subtotal = calculateQuotationItemSubtotal({
          ...nextItem,
          subtotal: it.subtotal,
        });
        return nextItem;
      });

      const finalTotals = calculateQuotationTotals({
        items: normalizedItems,
        biayaPengiriman,
        biayaInstalasi,
        biayaTambahanLain,
        diskonKeseluruhan,
        manualGrandTotalOverride,
        manualGrandTotalValue,
      });

      const record: Quotation = {
        id: existing?.id || generateQuotationUuid(),
        userId: user.uid,
        nomorQuotation: cleanNumber,
        tanggalQuotation: tanggalQuotation || todayIsoDate(),
        masaBerlakuHari: Math.max(1, Number(masaBerlakuHari) || 14),
        berlakuHingga:
          berlakuHingga ||
          addDaysIso(tanggalQuotation || todayIsoDate(), Math.max(1, Number(masaBerlakuHari) || 14)),
        status,
        customerId: customerId || '',
        namaPerusahaan: toUpperText(namaPerusahaan),
        namaPic: toUpperText(namaPic),
        noWa: normalizeIndonesianPhone(noWa),
        alamatPelanggan: toUpperText(alamatPelanggan),
        items: normalizedItems,
        subtotalUnit: finalTotals.subtotalUnit,
        totalDiskonItem: finalTotals.totalDiskonItem,
        biayaPengiriman: finalTotals.biayaPengiriman,
        biayaInstalasi: finalTotals.biayaInstalasi,
        biayaTambahanLain: finalTotals.biayaTambahanLain,
        diskonKeseluruhan: finalTotals.diskonKeseluruhan,
        catatanBiaya: toUpperText(catatanBiaya),
        totalDiskon: finalTotals.totalDiskon,
        totalBiayaTambahan: finalTotals.totalBiayaTambahan,
        grandTotal: finalTotals.grandTotal,
        manualGrandTotalOverride: Boolean(manualGrandTotalOverride),
        ketentuanPembayaran: ketentuanPembayaran.trim(),
        ketentuanPengiriman: ketentuanPengiriman.trim(),
        ketentuanPenggunaan: ketentuanPenggunaan.trim(),
        ketentuanPerawatan: ketentuanPerawatan.trim(),
        ketentuanMasaBerlaku: ketentuanMasaBerlaku.trim(),
        ketentuanLain: ketentuanLain.trim(),
        convertedTransactionId: existing?.convertedTransactionId || '',
        convertedInvoiceNumber: existing?.convertedInvoiceNumber || '',
        convertedAt: existing?.convertedAt || '',
        namaSales: toUpperText(settings.officerName || settings.ownerName || user.displayName || ''),
        catatan: existing?.catatan || '',
        clientCreatedAt: existing?.clientCreatedAt,
      };

      await upsertRecord('quotations', record);
      setShowForm(false);
      notify(
        existing
          ? `Quotation ${record.nomorQuotation} berhasil diperbarui.`
          : `Quotation ${record.nomorQuotation} berhasil dibuat & tersimpan.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan quotation.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // =========================================================================
  // LIST & DETAIL ACTIONS
  // =========================================================================
  const handleChangeStatus = async (q: Quotation, nextStatus: QuotationStatus) => {
    if (q.status === nextStatus) return;
    setStatusBusyId(q.id);
    try {
      await upsertRecord('quotations', {
        ...q,
        status: nextStatus,
      });
      notify(`Status ${q.nomorQuotation} diubah menjadi ${nextStatus}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengubah status quotation.', 'error');
    } finally {
      setStatusBusyId(null);
    }
  };

  const handleDuplicate = async (q: Quotation) => {
    if (!user) return;
    try {
      const today = todayIsoDate();
      const validDays = Math.max(1, Number(q.masaBerlakuHari) || 14);
      const nextNum = generateQuotationNumber(data.quotations.map((x) => x.nomorQuotation));
      const cloned: Quotation = {
        ...q,
        id: generateQuotationUuid(),
        userId: user.uid,
        nomorQuotation: nextNum,
        tanggalQuotation: today,
        berlakuHingga: addDaysIso(today, validDays),
        status: 'DRAFT',
        items: (q.items || []).map((it) => ({ ...it, id: generateId('qitem') })),
        convertedTransactionId: '',
        convertedInvoiceNumber: '',
        convertedAt: '',
        clientCreatedAt: undefined,
        clientUpdatedAt: undefined,
        createdAt: undefined,
        updatedAt: undefined,
      };
      await upsertRecord('quotations', cloned);
      notify(`Quotation diduplikat menjadi ${cloned.nomorQuotation} (DRAFT).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menduplikat quotation.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingQuotation) return;
    setDeletingLoading(true);
    try {
      await deleteRecord('quotations', deletingQuotation.id);
      if (detailQuotationId === deletingQuotation.id) {
        setDetailQuotationId(null);
      }
      notify(`Quotation ${deletingQuotation.nomorQuotation} berhasil dihapus.`, 'success');
      setDeletingQuotation(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus quotation.', 'error');
    } finally {
      setDeletingLoading(false);
    }
  };

  const handlePreviewPdf = (q: Quotation) => {
    setPdfPreviewDoc({
      title: `Quotation ${q.nomorQuotation}`,
      fileName: `Quotation_${q.nomorQuotation.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
      generate: () => buildQuotationPdfResult({ quotation: q, settings }),
    });
  };

  const handleDownloadPdf = async (q: Quotation) => {
    setPdfBusyId(q.id);
    try {
      const result = await buildQuotationPdfResult({ quotation: q, settings });
      const url = createPdfBlobUrl(result.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify(`PDF ${result.fileName} berhasil diunduh.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat file PDF quotation.', 'error');
    } finally {
      setPdfBusyId(null);
    }
  };

  const handleShareWhatsApp = async (q: Quotation) => {
    setWaBusyId(q.id);
    try {
      const result = await buildQuotationPdfResult({ quotation: q, settings });
      const message = buildQuotationWhatsAppMessage(q, settings);
      const pdfFile = new File([result.data.slice().buffer], result.fileName, {
        type: 'application/pdf',
      });

      // Prefer native Web Share API with PDF file (ideal on Android Chrome/PWA → share straight to WhatsApp)
      const canShareFiles =
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [pdfFile] });

      if (canShareFiles) {
        try {
          await navigator.share({
            title: `Quotation ${q.nomorQuotation}`,
            text: message,
            files: [pdfFile],
          });
          if (q.status === 'DRAFT') {
            await upsertRecord('quotations', { ...q, status: 'TERKIRIM' });
          }
          notify('PDF Quotation siap dibagikan melalui WhatsApp.', 'success');
          return;
        } catch (shareErr) {
          // If user explicitly cancelled share sheet, don't force popup; otherwise fall back to download + WA link
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return;
          }
        }
      }

      // Desktop / fallback: download PDF + open WhatsApp link with formatted quotation summary
      const blobUrl = createPdfBlobUrl(result.data);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = result.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

      const waUrl = buildWhatsAppLink(q.noWa || '', message);
      const link = document.createElement('a');
      link.href = waUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      if (q.status === 'DRAFT') {
        await upsertRecord('quotations', { ...q, status: 'TERKIRIM' });
      }
      notify(
        'PDF diunduh & WhatsApp dibuka. Silakan lampirkan file PDF yang baru diunduh ke chat WhatsApp.',
        'info'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membagikan quotation ke WhatsApp.', 'error');
    } finally {
      setWaBusyId(null);
    }
  };

  const handleConvertToTransaction = (q: Quotation) => {
    if (q.status !== 'DISETUJUI') {
      notify(
        'Ubah status quotation menjadi DISETUJUI terlebih dahulu untuk konversi ke transaksi sewa.',
        'warning'
      );
      return;
    }
    setDetailQuotationId(null);
    navigateWithIntent({
      tab: 'transactions',
      entityId: q.id,
      action: 'convert-quotation',
    });
  };

  const resetTermsToDefault = () => {
    setKetentuanPembayaran(DEFAULT_QUOTATION_TERMS.ketentuanPembayaran);
    setKetentuanPengiriman(DEFAULT_QUOTATION_TERMS.ketentuanPengiriman);
    setKetentuanPenggunaan(DEFAULT_QUOTATION_TERMS.ketentuanPenggunaan);
    setKetentuanPerawatan(DEFAULT_QUOTATION_TERMS.ketentuanPerawatan);
    setKetentuanMasaBerlaku(DEFAULT_QUOTATION_TERMS.ketentuanMasaBerlaku);
    setKetentuanLain(DEFAULT_QUOTATION_TERMS.ketentuanLain);
    notify('Syarat & ketentuan dikembalikan ke template default.', 'info');
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
            Quotation / Penawaran Harga
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Buat penawaran harga sewa freezer profesional, kirim PDF via WhatsApp, dan konversi ke transaksi sewa.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white shadow-[0_0_16px_rgba(56,189,248,0.28)] text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Buat Quotation
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-3.5">
          <p className="text-xs font-medium text-slate-400">Total Quotation</p>
          <p className="text-xl sm:text-2xl font-extrabold text-white mt-1 tabular-nums">
            {kpiStats.total}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Semua arsip penawaran</p>
        </div>
        <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-3.5">
          <p className="text-xs font-medium text-slate-400">Draft / Terkirim</p>
          <p className="text-xl sm:text-2xl font-extrabold text-cyan-300 mt-1 tabular-nums">
            {kpiStats.menunggu}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Menunggu konfirmasi</p>
        </div>
        <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-3.5">
          <p className="text-xs font-medium text-slate-400">Disetujui</p>
          <p className="text-xl sm:text-2xl font-extrabold text-emerald-300 mt-1 tabular-nums">
            {kpiStats.disetujui}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Siap / sudah dikonversi</p>
        </div>
        <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-3.5">
          <p className="text-xs font-medium text-slate-400">Nilai Penawaran Aktif</p>
          <p className="text-base sm:text-lg font-extrabold text-white mt-1.5 tabular-nums truncate">
            {formatRupiah(kpiStats.nilaiAktif)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Di luar ditolak / kadaluwarsa</p>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor quotation, nama pelanggan, atau perusahaan..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400 focus:bg-[#0B1836] transition-colors"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowDateFilters((v) => !v)}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 ${
              showDateFilters || dateFrom || dateTo
                ? 'border-cyan-400/45 bg-sky-500/15 text-cyan-300'
                : 'border-sky-400/25 bg-[#0B1220] text-slate-200 text-slate-200 hover:bg-white/10'
            }`}
          >
            <Filter className="w-4 h-4" />
            Filter Tanggal
            {(dateFrom || dateTo) && (
              <span className="font-mono text-[11px]">(Aktif)</span>
            )}
          </button>
        </div>

        {/* Status Segmented Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(['ALL', ...QUOTATION_STATUSES] as const).map((st) => {
            const active = statusFilter === st;
            const count =
              st === 'ALL'
                ? data.quotations.length
                : data.quotations.filter((q) => q.status === st).length;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#0C2650] to-[#0A1E42] border border-sky-400/25 text-white'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                {st === 'ALL' ? 'Semua' : st} ({count})
              </button>
            );
          })}
        </div>

        {/* Collapsible Date Filter Row */}
        {showDateFilters && (
          <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-sky-400/20 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-sky-400/20 text-xs text-slate-100"
              />
            </div>
            <div>
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                }}
                className="w-full min-h-[40px] px-3 rounded-xl border border-sky-400/20 text-xs font-semibold text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                Reset Filter Tanggal
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Quotation List */}
      {filteredQuotations.length === 0 ? (
        <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-8 sm:p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-cyan-300 flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-base font-bold text-white">
              {data.quotations.length === 0
                ? 'Belum Ada Quotation Penawaran'
                : 'Tidak Ada Quotation Sesuai Filter'}
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              {data.quotations.length === 0
                ? 'Buat penawaran harga pertama untuk pelanggan Anda dengan perhitungan otomatis dan export PDF siap kirim via WhatsApp.'
                : 'Coba ubah kata kunci pencarian, status, atau rentang tanggal.'}
            </p>
          </div>
          {data.quotations.length === 0 && (
            <button
              type="button"
              onClick={openCreateForm}
              className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white shadow-[0_0_16px_rgba(56,189,248,0.28)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Buat Quotation Pertama
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredQuotations.map((q) => {
            const statusMeta = getQuotationStatusMeta(q.status);
            const pastValid = isQuotationPastValidDate(q);
            const totalUnits = (q.items || []).reduce((s, it) => s + (Number(it.jumlahUnit) || 1), 0);
            const isPdfBusy = pdfBusyId === q.id;
            const isWaBusy = waBusyId === q.id;

            return (
              <article
                key={q.id}
                className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-4 space-y-3.5 hover:border-cyan-400/40 transition-colors"
              >
                {/* Header Row: Number, Customer, Status & Total */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-cyan-300">
                        {q.nomorQuotation}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-slate-400 inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {formatDateId(q.tanggalQuotation)}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className={pastValid ? 'text-amber-300 font-semibold' : 'text-slate-400'}>
                        Berlaku s/d {formatDateId(q.berlakuHingga)}
                      </span>
                    </div>

                    <h2 className="text-base font-bold text-white truncate">
                      {q.namaPerusahaan || q.namaPic || 'Pelanggan Tanpa Nama'}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300">
                      {q.namaPic && q.namaPerusahaan && (
                        <span>PIC: {q.namaPic}</span>
                      )}
                      {q.noWa && (
                        <>
                          {q.namaPic && q.namaPerusahaan && <span className="text-slate-300">·</span>}
                          <span className="font-mono">{q.noWa}</span>
                        </>
                      )}
                      <span className="text-slate-300">·</span>
                      <span>
                        {q.items?.length || 0} item ({totalUnits} unit)
                      </span>
                    </div>

                    {pastValid && q.status !== 'KADALUWARSA' && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 pt-0.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Masa berlaku penawaran telah lewat — pertimbangkan perbarui tanggal atau ubah status ke KADALUWARSA.
                      </div>
                    )}

                    {q.convertedTransactionId && (
                      <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Sudah dikonversi ke Transaksi {q.convertedInvoiceNumber || ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            navigateWithIntent({
                              tab: 'transactions',
                              entityId: q.convertedTransactionId,
                            })
                          }
                          className="text-cyan-300 hover:underline font-semibold cursor-pointer"
                        >
                          Buka Transaksi
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right Side: Total & Status Selector */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 border-t sm:border-t-0 border-white/10 pt-2.5 sm:pt-0">
                    <div className="text-left sm:text-right">
                      <p className="text-[11px] text-slate-400">Total Penawaran</p>
                      <p className="text-lg font-extrabold text-white tabular-nums">
                        {formatRupiah(q.grandTotal)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={`Ubah status ${q.nomorQuotation}`}
                        value={q.status}
                        disabled={statusBusyId === q.id}
                        onChange={(e) => void handleChangeStatus(q, e.target.value as QuotationStatus)}
                        className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold cursor-pointer focus:outline-none focus:ring-2 focus:ring-cyan-400/30 ${statusMeta.badgeClass}`}
                      >
                        {QUOTATION_STATUSES.map((st) => (
                          <option key={st} value={st} className="bg-[#131F35] text-slate-100">
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Action Buttons Row */}
                <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDetailQuotationId(q.id)}
                    className="min-h-[38px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-slate-200 hover:bg-white/10 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-cyan-300" />
                    Detail
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(q)}
                    className="min-h-[38px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-slate-200 hover:bg-white/10 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-slate-300" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePreviewPdf(q)}
                    className="min-h-[38px] px-3 rounded-xl border border-sky-400/30 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Lihat PDF
                  </button>
                  <button
                    type="button"
                    disabled={isPdfBusy}
                    onClick={() => void handleDownloadPdf(q)}
                    className="min-h-[38px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-slate-200 hover:bg-white/10 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {isPdfBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-cyan-300" />
                    )}
                    Unduh PDF
                  </button>
                  <button
                    type="button"
                    disabled={isWaBusy}
                    onClick={() => void handleShareWhatsApp(q)}
                    className="min-h-[38px] px-3 rounded-xl border border-emerald-400/30 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {isWaBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <MessageCircle className="w-3.5 h-3.5" />
                    )}
                    Kirim WA
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDuplicate(q)}
                    className="min-h-[38px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-slate-200 hover:bg-white/10 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    Duplikat
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingQuotation(q)}
                    className="min-h-[38px] px-3 rounded-xl border border-rose-400/35 bg-[#131F35] hover:bg-rose-500/20 text-xs font-semibold text-rose-300 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>

                  {q.status === 'DISETUJUI' && (
                    <button
                      type="button"
                      onClick={() => handleConvertToTransaction(q)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#0A2540] hover:bg-[#0284C7] text-white text-xs font-bold inline-flex items-center gap-1.5 ml-auto transition-colors cursor-pointer"
                    >
                      <ArrowRightCircle className="w-4 h-4 text-[#38BDF8]" />
                      {q.convertedTransactionId
                        ? 'Konversi Ulang ke Transaksi'
                        : 'Konversi Menjadi Transaksi Sewa'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* =================================================================== */}
      {/* CREATE / EDIT QUOTATION MODAL                                       */}
      {/* =================================================================== */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit Quotation' : 'Buat Quotation Baru'}
        >
          <div className="w-full max-w-3xl max-h-[94vh] bg-[#131F35] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3.5 bg-gradient-to-r from-[#0C2650] to-[#0A1E42] border border-sky-400/25 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-bold truncate">
                  {editingId ? `Edit Quotation · ${nomorQuotation}` : 'Buat Quotation Penawaran Baru'}
                </h2>
                <p className="text-[11px] text-sky-200 truncate">
                  Grand Total Sementara: {formatRupiah(formTotals.grandTotal)} ({formTotals.totalUnitCount} unit)
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowForm(false)}
                aria-label="Tutup form"
                className="min-h-[40px] min-w-[40px] rounded-xl text-sky-100 hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Section Step Tabs (compact mobile ergonomics) */}
            <div className="px-4 sm:px-6 py-2 bg-[#0B1220] border-b border-sky-400/20 flex items-center gap-1.5 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'info', label: '1. Info & Pelanggan' },
                  { id: 'items', label: `2. Unit & Biaya (${items.length})` },
                  { id: 'terms', label: '3. Syarat & Ketentuan' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFormTab(t.id)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    formTab === t.id
                      ? 'bg-[#0284C7] text-white shadow-xs'
                      : 'bg-[#131F35] text-slate-300 border border-sky-400/20 hover:bg-white/10'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Scrollable Form Body */}
            <form onSubmit={handleSaveQuotation} className="flex-1 overflow-y-auto flex flex-col min-h-0">
              <div className="p-4 sm:p-6 space-y-5 flex-1">
                {/* --------------------------------------------------------- */}
                {/* TAB 1: INFORMASI QUOTATION + INFORMASI PELANGGAN          */}
                {/* --------------------------------------------------------- */}
                {formTab === 'info' && (
                  <>
                    {/* A. Informasi Quotation */}
                    <section className="space-y-3">
                      <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                        A. Informasi Quotation
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Nomor Quotation
                          </label>
                          <input
                            value={nomorQuotation}
                            onChange={(e) => setNomorQuotation(e.target.value)}
                            required
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono uppercase focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Status Quotation
                          </label>
                          <select
                            value={status}
                            onChange={(e) => setStatus(e.target.value as QuotationStatus)}
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-semibold bg-[#131F35] focus:outline-none focus:border-sky-400"
                          >
                            {QUOTATION_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Tanggal Quotation
                          </label>
                          <input
                            type="date"
                            value={tanggalQuotation}
                            onChange={(e) => {
                              const nextDate = e.target.value;
                              setTanggalQuotation(nextDate);
                              if (!manualExpiryEdited && nextDate) {
                                setBerlakuHingga(addDaysIso(nextDate, masaBerlakuHari || 14));
                              }
                            }}
                            required
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs font-semibold text-slate-200 mb-1">
                              Masa Berlaku (Hari)
                            </label>
                            <NominalInput
                              value={masaBerlakuHari}
                              min={1}
                              max={365}
                              placeholder="14"
                              onChange={(days) => {
                                setMasaBerlakuHari(days);
                                if (!manualExpiryEdited && days > 0) {
                                  setBerlakuHingga(addDaysIso(tanggalQuotation, days));
                                }
                              }}
                              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono focus:outline-none focus:border-sky-400"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-200 mb-1">
                              Berlaku Hingga
                            </label>
                            <input
                              type="date"
                              value={berlakuHingga}
                              onChange={(e) => {
                                setManualExpiryEdited(true);
                                setBerlakuHingga(e.target.value);
                              }}
                              className="w-full min-h-[44px] px-2.5 rounded-xl border border-sky-400/25 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                            />
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* B. Informasi Pelanggan */}
                    <section className="space-y-3 pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                        <h3 className="text-sm font-bold text-white">
                          B. Informasi Pelanggan
                        </h3>
                        <button
                          type="button"
                          onClick={() => setShowQuickCustomer((v) => !v)}
                          className="min-h-[34px] px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-cyan-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          {showQuickCustomer ? 'Tutup Form Pelanggan Baru' : 'Tambah Pelanggan Baru'}
                        </button>
                      </div>

                      {/* Inline Quick Add Customer */}
                      {showQuickCustomer && (
                        <div className="rounded-2xl bg-sky-500/12 border border-sky-400/30 p-3.5 space-y-3">
                          <p className="text-xs font-bold text-white">
                            Simpan Pelanggan Baru ke Database Pelanggan
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                                Nama Perusahaan / Usaha
                              </label>
                              <input
                                value={quickCustUsaha}
                                onChange={(e) => setQuickCustUsaha(e.target.value)}
                                placeholder="CONTOH: PT FROZEN MAKMUR / TOKO BERKAH"
                                className="w-full min-h-[40px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs uppercase"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                                Nama PIC / Pelanggan *
                              </label>
                              <input
                                value={quickCustNama}
                                onChange={(e) => setQuickCustNama(e.target.value)}
                                placeholder="NAMA LENGKAP PIC"
                                className="w-full min-h-[40px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs uppercase"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                                Nomor WhatsApp
                              </label>
                              <input
                                value={quickCustWa}
                                onChange={(e) => setQuickCustWa(e.target.value)}
                                placeholder="0812xxxxxxxx"
                                className="w-full min-h-[40px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                                Alamat
                              </label>
                              <input
                                value={quickCustAlamat}
                                onChange={(e) => setQuickCustAlamat(e.target.value)}
                                placeholder="ALAMAT USAHA / LOKASI"
                                className="w-full min-h-[40px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs uppercase"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowQuickCustomer(false)}
                              className="min-h-[38px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-semibold text-slate-300 cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={savingQuickCust}
                              onClick={() => void handleSaveQuickCustomer()}
                              className="min-h-[38px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                            >
                              {savingQuickCust ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Save className="w-3.5 h-3.5" />
                              )}
                              Simpan & Pilih Pelanggan
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Existing Customer Picker */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="sm:col-span-2 space-y-1.5">
                          <label className="block text-xs font-semibold text-slate-200">
                            Pilih Pelanggan dari Database ({data.customers.length} tersedia)
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="search"
                              value={customerSearch}
                              onChange={(e) => setCustomerSearch(e.target.value)}
                              placeholder="Cari nama/usaha pelanggan..."
                              className="min-h-[44px] px-3 rounded-xl border border-sky-400/20 bg-[#0B1220] text-xs uppercase focus:outline-none focus:border-sky-400"
                            />
                            <select
                              value={customerId}
                              onChange={(e) => handleSelectExistingCustomer(e.target.value)}
                              className="sm:col-span-2 min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm focus:outline-none focus:border-sky-400"
                            >
                              <option value="">-- Input Manual atau Pilih Pelanggan --</option>
                              {matchingCustomers.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.nama}
                                  {c.namaUsaha ? ` (${c.namaUsaha})` : ''}
                                  {c.noWa ? ` · ${c.noWa}` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Nama Perusahaan / Usaha
                          </label>
                          <input
                            value={namaPerusahaan}
                            onChange={(e) => setNamaPerusahaan(e.target.value)}
                            placeholder="CONTOH: CV BERKAH FROZEN FOOD"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm uppercase focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Nama PIC *
                          </label>
                          <input
                            value={namaPic}
                            onChange={(e) => setNamaPic(e.target.value)}
                            placeholder="NAMA PENANGGUNG JAWAB"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm uppercase focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Nomor WhatsApp
                          </label>
                          <input
                            value={noWa}
                            onChange={(e) => setNoWa(e.target.value)}
                            placeholder="0812-xxxx-xxxx"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Alamat Pelanggan / Lokasi
                          </label>
                          <input
                            value={alamatPelanggan}
                            onChange={(e) => setAlamatPelanggan(e.target.value)}
                            placeholder="ALAMAT LENGKAP"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm uppercase focus:outline-none focus:border-sky-400"
                          />
                        </div>
                      </div>
                    </section>
                  </>
                )}

                {/* --------------------------------------------------------- */}
                {/* TAB 2: DETAIL PENAWARAN UNIT + BIAYA TAMBAHAN + TOTAL     */}
                {/* --------------------------------------------------------- */}
                {formTab === 'items' && (
                  <>
                    {/* C. Detail Penawaran Unit */}
                    <section className="space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                        <h3 className="text-sm font-bold text-white">
                          C. Detail Penawaran Unit Freezer
                        </h3>
                        <button
                          type="button"
                          onClick={handleAddItemRow}
                          className="min-h-[36px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-cyan-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Tambah Unit
                        </button>
                      </div>

                      <div className="space-y-3">
                        {items.map((item, idx) => (
                          <div
                            key={item.id}
                            className="rounded-2xl border border-sky-400/20 bg-[#0B1220] p-3.5 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-white">
                                Item #{idx + 1}
                                {item.kodeUnit ? ` · ${item.kodeUnit}` : ''}
                              </span>
                              {items.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItemRow(item.id)}
                                  className="text-xs font-semibold text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Hapus
                                </button>
                              )}
                            </div>

                            {/* Master Unit Selector */}
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                Pilih dari Master Unit Freezer (Opsional — otomatis isi spesifikasi & tarif)
                              </label>
                              <select
                                value={item.unitId || ''}
                                onChange={(e) => handleSelectMasterUnitForItem(item.id, e.target.value)}
                                className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                              >
                                <option value="">-- Pilih Master Unit atau Isi Manual di Bawah --</option>
                                {sortedMasterUnits.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.kodeUnit} · {u.jenisUnit} {u.merek} {u.model || u.namaUnit} (
                                    {u.kapasitasLiter || u.kapasitas || 0}L) [{u.statusUnit}]
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Spec Grid */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Jenis Freezer
                                </label>
                                <select
                                  value={
                                    UNIT_KINDS.some(
                                      (k) => k.toUpperCase() === (item.jenisUnit || '').toUpperCase()
                                    )
                                      ? UNIT_KINDS.find(
                                          (k) =>
                                            k.toUpperCase() === (item.jenisUnit || '').toUpperCase()
                                        ) || 'Chest Freezer'
                                      : 'Freezer lainnya'
                                  }
                                  onChange={(e) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      jenisUnit: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs"
                                >
                                  {UNIT_KINDS.map((kind) => (
                                    <option key={kind} value={kind}>
                                      {kind}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Merek
                                </label>
                                <input
                                  value={item.merek}
                                  onChange={(e) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      merek: e.target.value,
                                    }))
                                  }
                                  placeholder="GEA / MIDEA"
                                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs uppercase"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Tipe / Model
                                </label>
                                <input
                                  value={item.tipeModel}
                                  onChange={(e) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      tipeModel: e.target.value,
                                    }))
                                  }
                                  placeholder="AB-318-R"
                                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs uppercase"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Kapasitas (Liter)
                                </label>
                                <NominalInput
                                  value={item.kapasitasLiter}
                                  placeholder="300"
                                  onChange={(val) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      kapasitasLiter: val,
                                    }))
                                  }
                                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                                />
                              </div>
                            </div>

                            {/* Duration Preset Buttons */}
                            <div className="space-y-1.5">
                              <label className="block text-[11px] font-semibold text-slate-300">
                                Pilihan Periode Durasi Sewa (Hari)
                              </label>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {QUOTATION_DURATION_OPTIONS.map((days) => {
                                  const selected = Number(item.durasiHari) === days;
                                  return (
                                    <button
                                      key={days}
                                      type="button"
                                      onClick={() => handleDurationChangeForItem(item.id, days)}
                                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                                        selected
                                          ? 'bg-[#0284C7] text-white'
                                          : 'bg-[#131F35] border border-sky-400/20 text-slate-200 hover:bg-sky-500/20'
                                      }`}
                                    >
                                      {days} Hari
                                    </button>
                                  );
                                })}
                                <div className="w-24">
                                  <NominalInput
                                    value={item.durasiHari}
                                    min={1}
                                    placeholder="Custom"
                                    aria-label="Durasi sewa hari manual"
                                    onChange={(val) =>
                                      handleDurationChangeForItem(item.id, val || 0)
                                    }
                                    className="w-full min-h-[34px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* Qty, Unit Price, Discount, Subtotal */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Jumlah Unit
                                </label>
                                <NominalInput
                                  value={item.jumlahUnit}
                                  min={1}
                                  placeholder="1"
                                  onChange={(val) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      jumlahUnit: val,
                                      manualSubtotalOverride: false,
                                    }))
                                  }
                                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Harga Sewa / Unit (Rp)
                                </label>
                                <NominalInput
                                  value={item.hargaSewaPerUnit}
                                  placeholder="350000"
                                  onChange={(val) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      hargaSewaPerUnit: val,
                                      manualSubtotalOverride: false,
                                    }))
                                  }
                                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Diskon Item (Rp)
                                </label>
                                <NominalInput
                                  value={item.diskonItem}
                                  placeholder="0"
                                  onChange={(val) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      diskonItem: val,
                                      manualSubtotalOverride: false,
                                    }))
                                  }
                                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm font-mono"
                                />
                              </div>
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="text-[11px] font-semibold text-slate-300">
                                    Subtotal (Rp)
                                  </label>
                                  {item.manualSubtotalOverride && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateItem(item.id, (prev) => ({
                                          ...prev,
                                          manualSubtotalOverride: false,
                                        }))
                                      }
                                      className="text-[10px] font-semibold text-cyan-300 hover:underline cursor-pointer"
                                    >
                                      Auto
                                    </button>
                                  )}
                                </div>
                                <NominalInput
                                  value={item.subtotal}
                                  placeholder="0"
                                  onChange={(val) =>
                                    updateItem(item.id, (prev) => ({
                                      ...prev,
                                      subtotal: val,
                                      manualSubtotalOverride: true,
                                    }))
                                  }
                                  className="w-full min-h-[42px] px-3 rounded-xl border border-sky-400/35 bg-sky-500/12 text-sm font-mono font-bold text-white"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* D. Biaya Tambahan */}
                    <section className="space-y-3 pt-2">
                      <h3 className="text-sm font-bold text-white border-b border-white/10 pb-2">
                        D. Biaya Tambahan & Diskon Keseluruhan
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Biaya Pengiriman (Rp)
                          </label>
                          <NominalInput
                            value={biayaPengiriman}
                            placeholder="0"
                            onChange={setBiayaPengiriman}
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Biaya Instalasi (Rp)
                          </label>
                          <NominalInput
                            value={biayaInstalasi}
                            placeholder="0"
                            onChange={setBiayaInstalasi}
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Biaya Tambahan Lain (Rp)
                          </label>
                          <NominalInput
                            value={biayaTambahanLain}
                            placeholder="0"
                            onChange={setBiayaTambahanLain}
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Diskon Keseluruhan (Rp)
                          </label>
                          <NominalInput
                            value={diskonKeseluruhan}
                            placeholder="0"
                            onChange={setDiskonKeseluruhan}
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-4">
                          <label className="block text-xs font-semibold text-slate-200 mb-1">
                            Catatan Biaya
                          </label>
                          <input
                            value={catatanBiaya}
                            onChange={(e) => setCatatanBiaya(e.target.value)}
                            placeholder="CONTOH: ONGKIR PP AREA SOLO RAYA, INSTALASI LANTAI 1"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm uppercase"
                          />
                        </div>
                      </div>

                      {/* Live Calculation Box */}
                      <div className="rounded-2xl bg-gradient-to-r from-[#0C2650] to-[#0A1E42] border border-sky-400/25 text-white p-4 space-y-2 text-xs">
                        <div className="flex justify-between text-sky-100">
                          <span>Subtotal Unit ({formTotals.totalUnitCount} unit)</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatRupiah(formTotals.subtotalUnit)}
                          </span>
                        </div>
                        <div className="flex justify-between text-sky-100">
                          <span>Total Biaya Tambahan</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatRupiah(formTotals.totalBiayaTambahan)}
                          </span>
                        </div>
                        <div className="flex justify-between text-rose-200">
                          <span>Total Diskon (Item + Keseluruhan)</span>
                          <span className="font-mono font-semibold tabular-nums">
                            -{formatRupiah(formTotals.totalDiskon)}
                          </span>
                        </div>
                        <div className="pt-2 border-t border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-[#38BDF8]">GRAND TOTAL</p>
                            {manualGrandTotalOverride && (
                              <p className="text-[10px] text-amber-300">
                                Diedit manual (hitungan otomatis: {formatRupiah(formTotals.autoGrandTotal)})
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {manualGrandTotalOverride ? (
                              <>
                                <NominalInput
                                  value={manualGrandTotalValue}
                                  onChange={setManualGrandTotalValue}
                                  className="w-40 min-h-[38px] px-3 rounded-xl bg-[#131F35] text-white text-sm font-mono font-bold text-right"
                                />
                                <button
                                  type="button"
                                  onClick={() => setManualGrandTotalOverride(false)}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold cursor-pointer"
                                >
                                  Otomatis
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="text-xl font-extrabold tabular-nums">
                                  {formatRupiah(formTotals.grandTotal)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManualGrandTotalValue(formTotals.autoGrandTotal);
                                    setManualGrandTotalOverride(true);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold cursor-pointer"
                                >
                                  Edit
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </section>
                  </>
                )}

                {/* --------------------------------------------------------- */}
                {/* TAB 3: SYARAT DAN KETENTUAN                               */}
                {/* --------------------------------------------------------- */}
                {formTab === 'terms' && (
                  <section className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Syarat dan Ketentuan Penawaran
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          Seluruh klausul akan tercetak rapi pada dokumen PDF Quotation.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={resetTermsToDefault}
                        className="min-h-[34px] px-3 rounded-lg border border-sky-400/20 hover:bg-white/10 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Template Default
                      </button>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-200 mb-1">
                          1. Ketentuan Pembayaran
                        </label>
                        <textarea
                          rows={2}
                          value={ketentuanPembayaran}
                          onChange={(e) => setKetentuanPembayaran(e.target.value)}
                          className="w-full p-3 rounded-xl border border-sky-400/25 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-200 mb-1">
                          2. Ketentuan Pengiriman
                        </label>
                        <textarea
                          rows={2}
                          value={ketentuanPengiriman}
                          onChange={(e) => setKetentuanPengiriman(e.target.value)}
                          className="w-full p-3 rounded-xl border border-sky-400/25 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-200 mb-1">
                          3. Ketentuan Penggunaan Unit
                        </label>
                        <textarea
                          rows={2}
                          value={ketentuanPenggunaan}
                          onChange={(e) => setKetentuanPenggunaan(e.target.value)}
                          className="w-full p-3 rounded-xl border border-sky-400/25 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-200 mb-1">
                          4. Ketentuan Perawatan Freezer
                        </label>
                        <textarea
                          rows={2}
                          value={ketentuanPerawatan}
                          onChange={(e) => setKetentuanPerawatan(e.target.value)}
                          className="w-full p-3 rounded-xl border border-sky-400/25 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-200 mb-1">
                          5. Masa Berlaku Penawaran
                        </label>
                        <textarea
                          rows={2}
                          value={ketentuanMasaBerlaku}
                          onChange={(e) => setKetentuanMasaBerlaku(e.target.value)}
                          className="w-full p-3 rounded-xl border border-sky-400/25 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-200 mb-1">
                          6. Ketentuan Lain Sesuai Kesepakatan
                        </label>
                        <textarea
                          rows={2}
                          value={ketentuanLain}
                          onChange={(e) => setKetentuanLain(e.target.value)}
                          className="w-full p-3 rounded-xl border border-sky-400/25 text-xs sm:text-sm focus:outline-none focus:border-sky-400"
                        />
                      </div>
                    </div>
                  </section>
                )}
              </div>

              {/* Sticky Modal Footer */}
              <div className="px-4 sm:px-6 py-3.5 border-t border-sky-400/20 bg-[#0B1220] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  {formTab !== 'info' && (
                    <button
                      type="button"
                      onClick={() => setFormTab(formTab === 'terms' ? 'items' : 'info')}
                      className="min-h-[42px] px-3.5 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-semibold text-slate-200 cursor-pointer"
                    >
                      Sebelumnya
                    </button>
                  )}
                  {formTab !== 'terms' && (
                    <button
                      type="button"
                      onClick={() => setFormTab(formTab === 'info' ? 'items' : 'terms')}
                      className="min-h-[42px] px-3.5 rounded-xl border border-cyan-400/45 bg-sky-500/15 text-xs font-bold text-cyan-300 cursor-pointer"
                    >
                      Lanjut
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setShowForm(false)}
                    className="min-h-[42px] px-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs sm:text-sm font-semibold text-slate-200 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white shadow-[0_0_16px_rgba(56,189,248,0.28)] text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Menyimpan...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        Simpan Quotation
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* DETAIL QUOTATION MODAL                                              */}
      {/* =================================================================== */}
      {detailQuotation && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setDetailQuotationId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Detail ${detailQuotation.nomorQuotation}`}
        >
          <div
            className="w-full max-w-2xl max-h-[92vh] bg-[#131F35] rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-[#0C2650] to-[#0A1E42] border border-sky-400/25 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-[11px] text-sky-300 font-semibold">DETAIL PENAWARAN HARGA</p>
                <h3 className="text-base font-bold font-mono truncate">
                  {detailQuotation.nomorQuotation}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailQuotationId(null)}
                aria-label="Tutup detail"
                className="min-h-[40px] min-w-[40px] rounded-xl text-sky-100 hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {/* Top Meta & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#0B1220] border border-sky-400/20 p-3.5 space-y-1 text-xs">
                  <p className="text-[11px] font-bold text-cyan-300 inline-flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5" />
                    INFORMASI PELANGGAN
                  </p>
                  <p className="text-sm font-bold text-white">
                    {detailQuotation.namaPerusahaan || detailQuotation.namaPic}
                  </p>
                  {detailQuotation.namaPic && (
                    <p className="text-slate-300">PIC: {detailQuotation.namaPic}</p>
                  )}
                  {detailQuotation.noWa && (
                    <p className="font-mono text-slate-300">WA: {detailQuotation.noWa}</p>
                  )}
                  {detailQuotation.alamatPelanggan && (
                    <p className="text-slate-400">{detailQuotation.alamatPelanggan}</p>
                  )}
                </div>

                <div className="rounded-xl bg-sky-500/12 border border-sky-400/30 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Tanggal</span>
                    <span className="font-semibold text-white">
                      {formatDateId(detailQuotation.tanggalQuotation)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Berlaku Hingga</span>
                    <span className="font-semibold text-white">
                      {formatDateId(detailQuotation.berlakuHingga)} ({detailQuotation.masaBerlakuHari} hr)
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-slate-400">Status</span>
                    <select
                      value={detailQuotation.status}
                      disabled={statusBusyId === detailQuotation.id}
                      onChange={(e) =>
                        void handleChangeStatus(detailQuotation, e.target.value as QuotationStatus)
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold cursor-pointer ${
                        getQuotationStatusMeta(detailQuotation.status).badgeClass
                      }`}
                    >
                      {QUOTATION_STATUSES.map((st) => (
                        <option key={st} value={st} className="bg-[#131F35] text-slate-100">
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Linked Transaction Banner if converted */}
              {detailQuotation.convertedTransactionId && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-emerald-200">
                    <p className="font-bold">Terhubung dengan Transaksi Sewa</p>
                    <p className="text-[11px]">
                      Invoice: {detailQuotation.convertedInvoiceNumber || detailQuotation.convertedTransactionId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailQuotationId(null);
                      navigateWithIntent({
                        tab: 'transactions',
                        entityId: detailQuotation.convertedTransactionId,
                      });
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                  >
                    Buka Transaksi
                  </button>
                </div>
              )}

              {/* Unit Table */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-white">Rincian Unit Freezer</p>
                <div className="border border-sky-400/20 rounded-xl overflow-hidden divide-y divide-white/10">
                  {(detailQuotation.items || []).map((item, idx) => (
                    <div key={item.id || idx} className="p-3 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-white">
                          {idx + 1}. {[item.jenisUnit, item.merek, item.tipeModel].filter(Boolean).join(' ')}
                        </p>
                        <p className="text-slate-400 mt-0.5">
                          {item.kapasitasLiter > 0 ? `${item.kapasitasLiter}L · ` : ''}
                          {item.jumlahUnit} unit × {item.durasiHari} hari · {formatRupiah(item.hargaSewaPerUnit)}/unit
                          {item.diskonItem > 0 ? ` · Diskon -${formatRupiah(item.diskonItem)}` : ''}
                        </p>
                      </div>
                      <p className="font-mono font-bold text-white shrink-0 tabular-nums">
                        {formatRupiah(item.subtotal)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Financial Breakdown */}
              <div className="rounded-xl border border-sky-400/20 p-4 space-y-2 text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>Subtotal Unit</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatRupiah(detailQuotation.subtotalUnit)}
                  </span>
                </div>
                {detailQuotation.biayaPengiriman > 0 && (
                  <div className="flex justify-between text-slate-300">
                    <span>Biaya Pengiriman</span>
                    <span className="font-mono tabular-nums">
                      {formatRupiah(detailQuotation.biayaPengiriman)}
                    </span>
                  </div>
                )}
                {detailQuotation.biayaInstalasi > 0 && (
                  <div className="flex justify-between text-slate-300">
                    <span>Biaya Instalasi</span>
                    <span className="font-mono tabular-nums">
                      {formatRupiah(detailQuotation.biayaInstalasi)}
                    </span>
                  </div>
                )}
                {detailQuotation.biayaTambahanLain > 0 && (
                  <div className="flex justify-between text-slate-300">
                    <span>Biaya Tambahan Lainnya</span>
                    <span className="font-mono tabular-nums">
                      {formatRupiah(detailQuotation.biayaTambahanLain)}
                    </span>
                  </div>
                )}
                {detailQuotation.totalDiskon > 0 && (
                  <div className="flex justify-between text-rose-300">
                    <span>Total Diskon</span>
                    <span className="font-mono tabular-nums">
                      -{formatRupiah(detailQuotation.totalDiskon)}
                    </span>
                  </div>
                )}
                {detailQuotation.catatanBiaya && (
                  <p className="text-[11px] text-slate-400 pt-1">
                    Catatan Biaya: {detailQuotation.catatanBiaya}
                  </p>
                )}
                <div className="pt-2 border-t border-sky-400/20 flex justify-between items-center text-sm font-extrabold text-white">
                  <span>GRAND TOTAL</span>
                  <span className="font-mono text-base tabular-nums text-cyan-300">
                    {formatRupiah(detailQuotation.grandTotal)}
                  </span>
                </div>
              </div>

              {/* Syarat & Ketentuan */}
              <div className="space-y-2 text-xs">
                <p className="font-bold text-white">Syarat dan Ketentuan</p>
                <ol className="list-decimal pl-4 space-y-1.5 text-slate-300 leading-relaxed">
                  {detailQuotation.ketentuanPembayaran && (
                    <li>
                      <span className="font-semibold text-slate-100">Pembayaran: </span>
                      {detailQuotation.ketentuanPembayaran}
                    </li>
                  )}
                  {detailQuotation.ketentuanPengiriman && (
                    <li>
                      <span className="font-semibold text-slate-100">Pengiriman: </span>
                      {detailQuotation.ketentuanPengiriman}
                    </li>
                  )}
                  {detailQuotation.ketentuanPenggunaan && (
                    <li>
                      <span className="font-semibold text-slate-100">Penggunaan Unit: </span>
                      {detailQuotation.ketentuanPenggunaan}
                    </li>
                  )}
                  {detailQuotation.ketentuanPerawatan && (
                    <li>
                      <span className="font-semibold text-slate-100">Perawatan Freezer: </span>
                      {detailQuotation.ketentuanPerawatan}
                    </li>
                  )}
                  {detailQuotation.ketentuanMasaBerlaku && (
                    <li>
                      <span className="font-semibold text-slate-100">Masa Berlaku: </span>
                      {detailQuotation.ketentuanMasaBerlaku}
                    </li>
                  )}
                  {detailQuotation.ketentuanLain && (
                    <li>
                      <span className="font-semibold text-slate-100">Ketentuan Lain: </span>
                      {detailQuotation.ketentuanLain}
                    </li>
                  )}
                </ol>
              </div>
            </div>

            {/* Detail Footer CTA Bar */}
            <div className="px-5 py-3.5 border-t border-sky-400/20 bg-[#0B1220] flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openEditForm(detailQuotation)}
                className="min-h-[40px] px-3.5 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => handlePreviewPdf(detailQuotation)}
                className="min-h-[40px] px-3.5 rounded-xl border border-sky-400/30 bg-sky-500/15 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                PDF
              </button>
              <button
                type="button"
                disabled={waBusyId === detailQuotation.id}
                onClick={() => void handleShareWhatsApp(detailQuotation)}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {waBusyId === detailQuotation.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <MessageCircle className="w-3.5 h-3.5" />
                )}
                Bagikan WA
              </button>

              {detailQuotation.status === 'DISETUJUI' && (
                <button
                  type="button"
                  onClick={() => handleConvertToTransaction(detailQuotation)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#0A2540] hover:bg-[#0284C7] text-white text-xs font-bold inline-flex items-center gap-1.5 ml-auto cursor-pointer"
                >
                  <ArrowRightCircle className="w-4 h-4 text-[#38BDF8]" />
                  KONVERSI MENJADI TRANSAKSI SEWA
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PDF Preview Modal */}
      <PdfPreviewModal doc={pdfPreviewDoc} onClose={() => setPdfPreviewDoc(null)} />

      {/* Confirm Delete Modal */}
      <ConfirmDeleteModal
        open={Boolean(deletingQuotation)}
        title="Hapus Quotation Penawaran"
        itemLabel={
          deletingQuotation
            ? `${deletingQuotation.nomorQuotation} — ${deletingQuotation.namaPerusahaan || deletingQuotation.namaPic}`
            : ''
        }
        description="Dokumen quotation yang dihapus tidak dapat dipulihkan dari database lokal maupun cloud."
        warningNote={
          deletingQuotation?.convertedTransactionId
            ? `Quotation ini sudah terhubung dengan transaksi ${deletingQuotation.convertedInvoiceNumber || ''}. Menghapus quotation tidak akan menghapus transaksi sewa yang sudah dibuat.`
            : undefined
        }
        loading={deletingLoading}
        onCancel={() => setDeletingQuotation(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
