import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  Download,
  Edit3,
  Eye,
  FileText,
  PenTool,
  Plus,
  Printer,
  Save,
  Search,
  Share2,
  Trash2,
  Wallet,
  X,
  History,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  HAK_MILIK_PERIODS,
  PAYMENT_STATUSES,
  RENTAL_STATUSES,
  type PaymentStatus,
  type RentalProgram,
  type RentalStatus,
  type Transaction,
  type TransactionSignature,
  type TransactionUnitItem,
} from '../types';
import {
  addDaysIso,
  buildWhatsAppLink,
  formatDateId,
  formatRupiah,
  generateId,
  generateInvoiceCode,
  todayIsoDate,
} from '../utils/format';
import { generateContractPdf, generateInvoicePdf } from '../utils/pdfGenerator';
import { SignaturePad } from '../components/SignaturePad';
import { PhotoUploader } from '../components/PhotoUploader';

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
    saveFormDraft,
    removeFormDraft,
    navIntent,
    clearNavIntent,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);

  // Create / Edit Transaction Modal State
  const [showForm, setShowForm] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [nomorInvoice, setNomorInvoice] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [lokasiPenggunaan, setLokasiPenggunaan] = useState('');
  const [tanggalMulai, setTanggalMulai] = useState(todayIsoDate());
  const [durasiHari, setDurasiHari] = useState(30);
  const [tanggalAkhir, setTanggalAkhir] = useState(addDaysIso(todayIsoDate(), 30));
  const [tanggalJatuhTempo, setTanggalJatuhTempo] = useState(addDaysIso(todayIsoDate(), 30));
  const [ongkir, setOngkir] = useState(0);
  const [deposit, setDeposit] = useState(0);
  const [diskon, setDiskon] = useState(0);
  const [statusPenyewaan, setStatusPenyewaan] = useState<RentalStatus>('Dalam Penyewaan');
  const [namaPetugas, setNamaPetugas] = useState('');
  const [originalOfficerName, setOriginalOfficerName] = useState('');
  const [officerCorrectionReason, setOfficerCorrectionReason] = useState('');
  const [metodePembayaran, setMetodePembayaran] = useState('Transfer Bank');
  const [catatan, setCatatan] = useState('');
  const [selectedUnits, setSelectedUnits] = useState<DraftUnitSelection[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Payment Allocation Modal
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [payDate, setPayDate] = useState(todayIsoDate());
  const [payMethod, setPayMethod] = useState('Transfer Bank');
  const [payNote, setPayNote] = useState('');
  const [payProofPhoto, setPayProofPhoto] = useState<string[]>(['']);
  const [unitAllocations, setUnitAllocations] = useState<Record<string, number>>({});

  // Signature Modal
  const [showSigModal, setShowSigModal] = useState(false);
  const [sigCustomer, setSigCustomer] = useState('');
  const [sigOfficer, setSigOfficer] = useState('');

  // Extension Modal
  const [showExtModal, setShowExtModal] = useState(false);
  const [extDays, setExtDays] = useState(30);
  const [extNominal, setExtNominal] = useState(0);
  const [extNote, setExtNote] = useState('');

  // PDF Preview Modal
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);

  const selectedTx = useMemo(
    () => data.transactions.find((t) => t.id === selectedTxId) || null,
    [data.transactions, selectedTxId]
  );

  const selectedTxItems = useMemo(
    () => (selectedTx ? data.transaction_unit_items.filter((i) => i.transactionId === selectedTx.id) : []),
    [data.transaction_unit_items, selectedTx]
  );

  const selectedTxPayments = useMemo(
    () => (selectedTx ? data.payment_proofs.filter((p) => p.transactionId === selectedTx.id) : []),
    [data.payment_proofs, selectedTx]
  );

  const selectedTxSig = useMemo(
    () => (selectedTx ? data.transaction_signatures.find((s) => s.transactionId === selectedTx.id) : undefined),
    [data.transaction_signatures, selectedTx]
  );

  // Strict availability rule: ONLY units with statusUnit === 'Tersedia'
  const availableUnits = useMemo(
    () => data.freezer_units.filter((u) => u.statusUnit === 'Tersedia'),
    [data.freezer_units]
  );

  const resetForm = (prefillCustomerId = '') => {
    const start = todayIsoDate();
    const cust = data.customers.find((c) => c.id === prefillCustomerId);
    setEditingTxId(null);
    setNomorInvoice(generateInvoiceCode(data.transactions.map((t) => t.nomorInvoice)));
    setCustomerId(prefillCustomerId);
    setLokasiPenggunaan(cust?.lokasiPenggunaanDefault || '');
    setTanggalMulai(start);
    setDurasiHari(30);
    setTanggalAkhir(addDaysIso(start, 30));
    setTanggalJatuhTempo(addDaysIso(start, 30));
    setOngkir(0);
    setDeposit(0);
    setDiskon(0);
    setStatusPenyewaan('Dalam Penyewaan');
    setNamaPetugas(user?.displayName || '');
    setOriginalOfficerName('');
    setOfficerCorrectionReason('');
    setMetodePembayaran('Transfer Bank');
    setCatatan('');
    setSelectedUnits([]);
    setActiveDraftId(null);
  };

  // Handle Navigation Intents
  useEffect(() => {
    if (!navIntent || navIntent.tab !== 'transactions') return;
    if (navIntent.action?.startsWith('new-for-customer:')) {
      const cId = navIntent.action.replace('new-for-customer:', '');
      resetForm(cId);
      setShowForm(true);
    } else if (navIntent.action === 'resume-draft' && navIntent.draft) {
      const p = navIntent.draft.payload as Record<string, unknown>;
      setEditingTxId((p.editingTxId as string) || null);
      setNomorInvoice(String(p.nomorInvoice || generateInvoiceCode(data.transactions.map((t) => t.nomorInvoice))));
      setCustomerId(String(p.customerId || ''));
      setLokasiPenggunaan(String(p.lokasiPenggunaan || ''));
      setTanggalMulai(String(p.tanggalMulai || todayIsoDate()));
      setDurasiHari(Number(p.durasiHari || 30));
      setTanggalAkhir(String(p.tanggalAkhir || addDaysIso(todayIsoDate(), 30)));
      setTanggalJatuhTempo(String(p.tanggalJatuhTempo || addDaysIso(todayIsoDate(), 30)));
      setOngkir(Number(p.ongkir || 0));
      setDeposit(Number(p.deposit || 0));
      setDiskon(Number(p.diskon || 0));
      setStatusPenyewaan((p.statusPenyewaan as RentalStatus) || 'Dalam Penyewaan');
      setNamaPetugas(String(p.namaPetugas || ''));
      setSelectedUnits((p.selectedUnits as DraftUnitSelection[]) || []);
      setActiveDraftId(navIntent.draft.id);
      setShowForm(true);
    } else if (navIntent.entityId) {
      setSelectedTxId(navIntent.entityId);
      if (navIntent.action === 'open-payment') {
        setShowPaymentModal(true);
      }
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent, data.transactions]);

  // Auto-save transaction draft
  useEffect(() => {
    if (!showForm) return;
    const timer = setTimeout(() => {
      const draftId = activeDraftId || `draft_tx_${nomorInvoice || 'new'}`;
      setActiveDraftId(draftId);
      const cust = data.customers.find((c) => c.id === customerId);
      saveFormDraft(
        'transaction',
        `${nomorInvoice || 'Draft Transaksi'} — ${cust?.nama || 'Belum pilih pelanggan'}`,
        `${selectedUnits.length} unit dipilih · ${durasiHari} hari`,
        {
          editingTxId,
          nomorInvoice,
          customerId,
          lokasiPenggunaan,
          tanggalMulai,
          durasiHari,
          tanggalAkhir,
          tanggalJatuhTempo,
          ongkir,
          deposit,
          diskon,
          statusPenyewaan,
          namaPetugas,
          selectedUnits,
        },
        draftId
      );
    }, 900);
    return () => clearTimeout(timer);
  }, [
    showForm,
    editingTxId,
    nomorInvoice,
    customerId,
    lokasiPenggunaan,
    tanggalMulai,
    durasiHari,
    tanggalAkhir,
    tanggalJatuhTempo,
    ongkir,
    deposit,
    diskon,
    statusPenyewaan,
    namaPetugas,
    selectedUnits,
    activeDraftId,
    data.customers,
    saveFormDraft,
  ]);

  const subtotalSewa = useMemo(
    () => selectedUnits.reduce((sum, u) => sum + Number(u.hargaSewa || 0), 0),
    [selectedUnits]
  );

  const totalTagihan = Math.max(
    0,
    subtotalSewa + Number(ongkir || 0) + Number(deposit || 0) - Number(diskon || 0)
  );

  const handleAddUnitToTx = (unitId: string) => {
    if (!unitId) return;
    if (selectedUnits.some((s) => s.unitId === unitId)) {
      notify('Unit ini sudah ada dalam daftar transaksi.', 'warning');
      return;
    }
    const unit = availableUnits.find((u) => u.id === unitId);
    if (!unit) {
      notify('Hanya unit berstatus "Tersedia" yang dapat dipilih ke transaksi.', 'error');
      return;
    }
    const matchedTier =
      unit.priceList?.find((p) => p.programSewa === 'Sewa Reguler' && p.durasiHari === durasiHari) ||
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
        durasiHari,
        hargaSewa: matchedTier?.harga || 250000,
      },
    ]);
  };

  const openEditTx = (tx: Transaction) => {
    const items = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
    setEditingTxId(tx.id);
    setNomorInvoice(tx.nomorInvoice);
    setCustomerId(tx.customerId);
    setLokasiPenggunaan(tx.lokasiPenggunaan);
    setTanggalMulai(tx.tanggalMulai);
    setDurasiHari(tx.durasiHari);
    setTanggalAkhir(tx.tanggalAkhir);
    setTanggalJatuhTempo(tx.tanggalJatuhTempo);
    setOngkir(tx.ongkir);
    setDeposit(tx.deposit);
    setDiskon(tx.diskon);
    setStatusPenyewaan(tx.statusPenyewaan);
    setNamaPetugas(tx.namaPetugas);
    setOriginalOfficerName(tx.namaPetugas);
    setOfficerCorrectionReason('');
    setMetodePembayaran(tx.metodePembayaran || 'Transfer Bank');
    setCatatan(tx.catatan || '');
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
      notify('Pilih minimal 1 unit freezer berstatus "Tersedia".', 'error');
      return;
    }

    setSaving(true);
    try {
      const existingTx = editingTxId ? data.transactions.find((t) => t.id === editingTxId) : undefined;
      const txId = existingTx?.id || generateId('tx');
      const alreadyPaid = existingTx?.totalDibayar || 0;
      const sisa = Math.max(0, totalTagihan - alreadyPaid);
      const paymentStatus: PaymentStatus =
        sisa === 0 && totalTagihan > 0
          ? 'Lunas'
          : alreadyPaid > 0
            ? 'Dibayar Sebagian'
            : 'Belum Bayar';

      const officerLogs = [...(existingTx?.officerAuditLogs || [])];
      if (existingTx && originalOfficerName && namaPetugas.trim() !== originalOfficerName) {
        officerLogs.push({
          timestamp: new Date().toISOString(),
          previousName: originalOfficerName,
          newName: namaPetugas.trim(),
          reason: officerCorrectionReason.trim() || 'Koreksi nama petugas lapangan',
        });
      }

      const txRecord: Transaction = {
        id: txId,
        userId: user.uid,
        nomorInvoice: existingTx?.nomorInvoice || nomorInvoice,
        customerId: customer.id,
        customerNama: customer.nama,
        customerNik: customer.nik,
        customerWa: customer.noWa || customer.noHp,
        lokasiPenggunaan: lokasiPenggunaan.trim() || customer.lokasiPenggunaanDefault || customer.alamatKtp,
        gpsLat: customer.gpsLat ?? null,
        gpsLng: customer.gpsLng ?? null,
        tanggalMulai,
        tanggalAkhir,
        tanggalJatuhTempo,
        durasiHari: Number(durasiHari) || 30,
        subtotalSewa,
        ongkir: Number(ongkir) || 0,
        deposit: Number(deposit) || 0,
        diskon: Number(diskon) || 0,
        totalTagihan,
        totalDibayar: alreadyPaid,
        sisaTagihan: sisa,
        statusPembayaran: paymentStatus,
        statusPenyewaan,
        namaPetugas: namaPetugas.trim() || user.displayName || 'Petugas',
        metodePembayaran,
        parentTransactionId: existingTx?.parentTransactionId || '',
        isExtension: existingTx?.isExtension || false,
        extensionHistory: existingTx?.extensionHistory || [],
        officerAuditLogs: officerLogs,
        catatan: catatan.trim(),
      };

      await upsertRecord('transactions', txRecord);

      // Save each TransactionUnitItem and update FreezerUnit status
      for (const item of selectedUnits) {
        const existingItem = data.transaction_unit_items.find((i) => i.id === item.id);
        const unitItem: TransactionUnitItem = {
          id: item.id,
          userId: user.uid,
          transactionId: txId,
          unitId: item.unitId,
          kodeUnit: item.kodeUnit,
          namaUnit: item.namaUnit,
          programSewa: item.programSewa,
          periodeHakMilikBulan: item.programSewa === 'Sewa Hak Milik' ? item.periodeHakMilikBulan : 0,
          pembayaranKe: item.programSewa === 'Sewa Hak Milik' ? item.pembayaranKe : 0,
          statusHakMilik:
            item.programSewa === 'Sewa Hak Milik'
              ? item.pembayaranKe >= item.periodeHakMilikBulan
                ? 'Lunas / Hak Milik'
                : 'Berjalan'
              : '',
          durasiHari: item.durasiHari,
          hargaSewa: Number(item.hargaSewa) || 0,
          dibayarAlokasi: existingItem?.dibayarAlokasi || 0,
          catatan: '',
        };
        await upsertRecord('transaction_unit_items', unitItem);

        // Update FreezerUnit status automatically
        const unitDoc = data.freezer_units.find((u) => u.id === item.unitId);
        if (unitDoc) {
          const nextUnitStatus =
            statusPenyewaan === 'Booking'
              ? 'Dipesan'
              : statusPenyewaan === 'Dalam Penyewaan'
                ? 'Sedang disewa'
                : statusPenyewaan === 'Selesai' || statusPenyewaan === 'Dibatalkan'
                  ? 'Tersedia'
                  : unitDoc.statusUnit;
          await upsertRecord('freezer_units', {
            ...unitDoc,
            statusUnit: nextUnitStatus,
            lokasiUnit:
              nextUnitStatus === 'Sedang disewa' || nextUnitStatus === 'Dipesan'
                ? txRecord.lokasiPenggunaan || unitDoc.lokasiUnit
                : unitDoc.lokasiUnit,
          });
        }
      }

      if (activeDraftId) await removeFormDraft(activeDraftId);
      setShowForm(false);
      setSelectedTxId(txId);
      notify(
        existingTx ? 'Transaksi sewa berhasil diperbarui.' : `Transaksi ${txRecord.nomorInvoice} berhasil dibuat.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Open Payment Allocation Modal
  const openPaymentAllocation = () => {
    if (!selectedTx) return;
    const initMap: Record<string, number> = {};
    for (const it of selectedTxItems) {
      initMap[it.id] = Math.max(0, it.hargaSewa - (it.dibayarAlokasi || 0));
    }
    setUnitAllocations(initMap);
    setPayDate(todayIsoDate());
    setPayMethod(selectedTx.metodePembayaran || 'Transfer Bank');
    setPayNote('');
    setPayProofPhoto(['']);
    setShowPaymentModal(true);
  };

  const handleSavePaymentAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTx) return;
    const totalAlloc = Object.values(unitAllocations).reduce((a, b) => a + Number(b || 0), 0);
    if (totalAlloc <= 0) {
      notify('Masukkan nominal alokasi pembayaran minimal > Rp 0.', 'error');
      return;
    }

    const proofId = generateId('pay');
    await upsertRecord('payment_proofs', {
      id: proofId,
      userId: user.uid,
      transactionId: selectedTx.id,
      customerId: selectedTx.customerId,
      tanggalBayar: payDate,
      nominal: totalAlloc,
      metode: payMethod,
      buktiFoto: payProofPhoto[0] || '',
      catatan: payNote.trim(),
    });

    // Save per-unit allocations & increment Sewa Hak Milik progress if full monthly installment met
    for (const it of selectedTxItems) {
      const alloc = Number(unitAllocations[it.id] || 0);
      if (alloc <= 0) continue;

      const nextAlokasi = (it.dibayarAlokasi || 0) + alloc;
      let nextPembayaranKe = it.pembayaranKe || 0;
      let nextStatusHm = it.statusHakMilik;
      if (it.programSewa === 'Sewa Hak Milik' && nextAlokasi >= it.hargaSewa) {
        nextPembayaranKe = Math.min(it.periodeHakMilikBulan || 12, Math.max(1, it.pembayaranKe || 1));
        if (nextPembayaranKe >= (it.periodeHakMilikBulan || 12)) {
          nextStatusHm = 'Lunas / Hak Milik';
        }
      }

      await upsertRecord('unit_payment_allocations', {
        id: generateId('alloc'),
        userId: user.uid,
        paymentProofId: proofId,
        transactionId: selectedTx.id,
        transactionUnitItemId: it.id,
        unitId: it.unitId,
        kodeUnit: it.kodeUnit,
        nominalAlokasi: alloc,
        pembayaranKeSnapshot: nextPembayaranKe,
      });

      await upsertRecord('transaction_unit_items', {
        ...it,
        dibayarAlokasi: nextAlokasi,
        pembayaranKe: nextPembayaranKe,
        statusHakMilik: nextStatusHm,
      });
    }

    const nextTotalDibayar = (selectedTx.totalDibayar || 0) + totalAlloc;
    const nextSisa = Math.max(0, selectedTx.totalTagihan - nextTotalDibayar);
    const nextStatusBayar: PaymentStatus =
      nextSisa === 0
        ? 'Lunas'
        : selectedTx.totalDibayar === 0 && nextTotalDibayar < selectedTx.totalTagihan
          ? 'DP / Uang Muka'
          : 'Dibayar Sebagian';

    await upsertRecord('transactions', {
      ...selectedTx,
      totalDibayar: nextTotalDibayar,
      sisaTagihan: nextSisa,
      statusPembayaran: nextStatusBayar,
    });

    setShowPaymentModal(false);
    notify(`Pembayaran ${formatRupiah(totalAlloc)} & alokasi per unit berhasil dicatat.`, 'success');
  };

  // Save Digital Signatures (Customer + Officer + Owner Permanent Snapshot)
  const openSignatureModal = () => {
    if (!selectedTx) return;
    setSigCustomer(selectedTxSig?.customerSignature || '');
    setSigOfficer(selectedTxSig?.officerSignature || '');
    setShowSigModal(true);
  };

  const handleSaveSignatures = async () => {
    if (!user || !selectedTx) return;
    const sigDoc: TransactionSignature = {
      id: selectedTxSig?.id || `sig_${selectedTx.id}`,
      userId: user.uid,
      transactionId: selectedTx.id,
      customerSignature: sigCustomer,
      officerSignature: sigOfficer,
      ownerSignatureSnapshot: settings.ownerSignature || '',
      customerName: selectedTx.customerNama,
      officerName: selectedTx.namaPetugas,
      ownerName: settings.ownerName,
      signedAt: new Date().toISOString(),
    };
    await upsertRecord('transaction_signatures', sigDoc);
    setShowSigModal(false);
    notify('Tanda tangan digital & snapshot TTD Owner tersimpan.', 'success');
  };

  // Extend Rental (Perpanjangan Sewa)
  const openExtensionModal = () => {
    if (!selectedTx) return;
    setExtDays(selectedTx.durasiHari || 30);
    setExtNominal(selectedTx.subtotalSewa || 0);
    setExtNote('');
    setShowExtModal(true);
  };

  const handleCreateExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTx) return;

    const newInv = generateInvoiceCode(data.transactions.map((t) => t.nomorInvoice));
    const newStart = selectedTx.tanggalAkhir || todayIsoDate();
    const newEnd = addDaysIso(newStart, extDays);
    const childId = generateId('tx');

    const childTx: Transaction = {
      ...selectedTx,
      id: childId,
      nomorInvoice: newInv,
      tanggalMulai: newStart,
      tanggalAkhir: newEnd,
      tanggalJatuhTempo: newEnd,
      durasiHari: extDays,
      subtotalSewa: Number(extNominal) || 0,
      ongkir: 0,
      deposit: 0,
      diskon: 0,
      totalTagihan: Number(extNominal) || 0,
      totalDibayar: 0,
      sisaTagihan: Number(extNominal) || 0,
      statusPembayaran: 'Belum Bayar',
      statusPenyewaan: 'Dalam Penyewaan',
      parentTransactionId: selectedTx.id,
      isExtension: true,
      extensionHistory: [],
      officerAuditLogs: [],
      catatan: extNote.trim() || `Perpanjangan dari ${selectedTx.nomorInvoice}`,
    };

    await upsertRecord('transactions', childTx);

    // Clone unit items for the extension & increment pembayaranKe for Sewa Hak Milik!
    const perUnitPrice =
      selectedTxItems.length > 0 ? Math.round((Number(extNominal) || 0) / selectedTxItems.length) : 0;
    for (const it of selectedTxItems) {
      const nextKe =
        it.programSewa === 'Sewa Hak Milik'
          ? Math.min(it.periodeHakMilikBulan || 12, (it.pembayaranKe || 1) + 1)
          : 0;
      await upsertRecord('transaction_unit_items', {
        ...it,
        id: generateId('item'),
        transactionId: childId,
        durasiHari: extDays,
        hargaSewa: perUnitPrice || it.hargaSewa,
        dibayarAlokasi: 0,
        pembayaranKe: nextKe,
        statusHakMilik:
          it.programSewa === 'Sewa Hak Milik'
            ? nextKe >= (it.periodeHakMilikBulan || 12)
              ? 'Lunas / Hak Milik'
              : 'Berjalan'
            : '',
      });
    }

    // Update parent transaction extensionHistory & due date
    const nextHistory = [
      ...(selectedTx.extensionHistory || []),
      {
        id: generateId('ext'),
        tanggalPerpanjangan: todayIsoDate(),
        childTransactionId: childId,
        childInvoiceNumber: newInv,
        durasiHariTambahan: extDays,
        tanggalJatuhTempoBaru: newEnd,
        nominal: Number(extNominal) || 0,
        catatan: extNote.trim(),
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
    notify(`Perpanjangan sewa ${newInv} berhasil dibuat hingga ${formatDateId(newEnd)}.`, 'success');
  };

  const handleShareWhatsApp = async (tx: Transaction) => {
    const items = data.transaction_unit_items.filter((i) => i.transactionId === tx.id);
    const unitLines = items
      .map((i) => `- ${i.kodeUnit} (${i.namaUnit}) [${i.programSewa}]`)
      .join('\n');
    const msg = [
      `*${settings.companyName}*`,
      `Invoice: *${tx.nomorInvoice}*`,
      `Pelanggan: ${tx.customerNama}`,
      `Periode: ${formatDateId(tx.tanggalMulai)} s.d. ${formatDateId(tx.tanggalAkhir)}`,
      `Jatuh Tempo: ${formatDateId(tx.tanggalJatuhTempo)}`,
      `Unit:\n${unitLines}`,
      `Total Tagihan: *${formatRupiah(tx.totalTagihan)}*`,
      `Dibayar: ${formatRupiah(tx.totalDibayar)} | Sisa: *${formatRupiah(tx.sisaTagihan)}*`,
      `Status: ${tx.statusPembayaran} (${tx.statusPenyewaan})`,
    ].join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: `Invoice ${tx.nomorInvoice}`, text: msg });
        return;
      } catch {
        // Fallback to wa.me
      }
    }
    window.open(buildWhatsAppLink(tx.customerWa, msg), '_blank', 'noopener,noreferrer');
  };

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

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#172B4D]">Transaksi Sewa (Single &amp; Multi-Unit)</h2>
          <p className="text-xs text-slate-500">
            {data.transactions.length} transaksi · {availableUnits.length} unit tersedia siap disewakan
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm(true);
          }}
          className="min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#0369A1] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Transaksi Baru
        </button>
      </div>

      {/* Filter & Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari no. invoice, pelanggan, NIK, atau lokasi..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:border-[#0284C7] focus:bg-white"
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
                  ? 'bg-[#0A2540] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st === 'ALL' ? 'Semua' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Transactions List */}
      {filteredTx.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center">
          <p className="text-sm font-semibold text-[#172B4D]">Belum ada transaksi sewa</p>
          <p className="mt-1 text-xs text-slate-500">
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
                className="rounded-2xl bg-white border border-slate-200 p-4 hover:border-[#0284C7] transition-colors cursor-pointer space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-mono font-bold text-[#0A2540]">{tx.nomorInvoice}</span>
                    {tx.isExtension && (
                      <span className="ml-2 text-[#0284C7] font-semibold">· Perpanjangan</span>
                    )}
                    <span className="text-slate-300 mx-1.5">·</span>
                    <span className="font-semibold text-slate-600">{tx.statusPenyewaan}</span>
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      tx.statusPembayaran === 'Lunas'
                        ? 'text-[#10B981]'
                        : tx.statusPembayaran === 'Terlambat'
                          ? 'text-[#EF4444]'
                          : 'text-[#F59E0B]'
                    }`}
                  >
                    {tx.statusPembayaran}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#172B4D] truncate">{tx.customerNama}</h3>
                    <p className="text-xs text-slate-500 truncate">
                      {items.length} unit ({items.map((i) => i.kodeUnit).join(', ') || '-'}) · Jatuh tempo{' '}
                      <span className="font-mono">{formatDateId(tx.tanggalJatuhTempo)}</span>
                    </p>
                  </div>
                  <div className="text-left sm:text-right font-mono tabular-nums shrink-0">
                    <p className="text-sm font-bold text-[#172B4D]">{formatRupiah(tx.totalTagihan)}</p>
                    <p className="text-xs text-slate-500">
                      Sisa: <strong className={tx.sisaTagihan > 0 ? 'text-[#EF4444]' : 'text-[#10B981]'}>{formatRupiah(tx.sisaTagihan)}</strong>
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
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedTxId(null)}
        >
          <div
            className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <p className="text-xs font-mono font-bold text-[#0284C7]">{selectedTx.nomorInvoice}</p>
                <h3 className="text-base font-bold text-[#172B4D]">{selectedTx.customerNama}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTxId(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Primary Action Toolbar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={openPaymentAllocation}
                  className="min-h-[42px] px-3 rounded-xl bg-[#10B981] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-600"
                >
                  <Wallet className="w-4 h-4" />
                  Bayar / Alokasi
                </button>
                <button
                  type="button"
                  onClick={openSignatureModal}
                  className="min-h-[42px] px-3 rounded-xl bg-[#0A2540] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0284C7]"
                >
                  <PenTool className="w-4 h-4" />
                  Tanda Tangan
                </button>
                <button
                  type="button"
                  onClick={openExtensionModal}
                  className="min-h-[42px] px-3 rounded-xl border border-[#0284C7] text-[#0284C7] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-sky-50"
                >
                  <CalendarPlus className="w-4 h-4" />
                  Perpanjang
                </button>
                <button
                  type="button"
                  onClick={() => handleShareWhatsApp(selectedTx)}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-[#172B4D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-50"
                >
                  <Share2 className="w-4 h-4 text-[#10B981]" />
                  Bagikan WA
                </button>
              </div>

              {/* PDF & Print Actions */}
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    generateInvoicePdf({
                      transaction: selectedTx,
                      items: selectedTxItems,
                      customer: data.customers.find((c) => c.id === selectedTx.customerId),
                      signature: selectedTxSig,
                      settings,
                      mode: 'download',
                    })
                  }
                  className="min-h-[38px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-[#172B4D] inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5 text-[#0284C7]" />
                  Unduh PDF Invoice
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const url = generateInvoicePdf({
                      transaction: selectedTx,
                      items: selectedTxItems,
                      customer: data.customers.find((c) => c.id === selectedTx.customerId),
                      signature: selectedTxSig,
                      settings,
                      mode: 'bloburl',
                    });
                    if (url) setPdfPreviewUrl(url);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-[#172B4D] inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <Eye className="w-3.5 h-3.5 text-[#0284C7]" />
                  Pratinjau Invoice
                </button>
                <button
                  type="button"
                  onClick={() =>
                    generateContractPdf({
                      transaction: selectedTx,
                      items: selectedTxItems,
                      customer: data.customers.find((c) => c.id === selectedTx.customerId),
                      signature: selectedTxSig,
                      settings,
                      mode: 'download',
                    })
                  }
                  className="min-h-[38px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-[#172B4D] inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <FileText className="w-3.5 h-3.5 text-[#0A2540]" />
                  PDF Surat Perjanjian
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[38px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-[#172B4D] inline-flex items-center gap-1.5 hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Cetak A4
                </button>
              </div>

              {/* Financial & Schedule Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-slate-500">Periode</p>
                  <p className="font-mono font-semibold text-[#172B4D] mt-0.5">
                    {formatDateId(selectedTx.tanggalMulai)} – {formatDateId(selectedTx.tanggalAkhir)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-slate-500">Total Tagihan</p>
                  <p className="font-mono font-bold text-[#172B4D] mt-0.5">{formatRupiah(selectedTx.totalTagihan)}</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-slate-500">Dibayar</p>
                  <p className="font-mono font-bold text-[#10B981] mt-0.5">{formatRupiah(selectedTx.totalDibayar)}</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-slate-500">Sisa Tagihan</p>
                  <p className="font-mono font-bold text-[#EF4444] mt-0.5">{formatRupiah(selectedTx.sisaTagihan)}</p>
                </div>
              </div>

              {/* Multi-Unit List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#0A2540]">Daftar Unit Sewa ({selectedTxItems.length})</h4>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {selectedTxItems.map((it) => (
                    <div key={it.id} className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-[#172B4D]">
                          <span className="font-mono">{it.kodeUnit}</span> · {it.namaUnit}
                        </p>
                        <p className="text-slate-500">
                          {it.programSewa}
                          {it.programSewa === 'Sewa Hak Milik'
                            ? ` · Periode ${it.periodeHakMilikBulan} bln · Pembayaran ke-${it.pembayaranKe} (${it.statusHakMilik || 'Berjalan'})`
                            : ` · ${it.durasiHari} hari`}
                        </p>
                      </div>
                      <div className="font-mono tabular-nums text-left sm:text-right">
                        <p className="font-bold text-[#172B4D]">{formatRupiah(it.hargaSewa)}</p>
                        <p className="text-[11px] text-[#10B981]">
                          Alokasi: {formatRupiah(it.dibayarAlokasi || 0)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Payment History */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#0A2540]">
                  Riwayat Pembayaran &amp; Bukti Transfer ({selectedTxPayments.length})
                </h4>
                {selectedTxPayments.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada pembayaran tercatat.</p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {selectedTxPayments.map((p) => (
                      <div key={p.id} className="p-3 text-xs flex items-center justify-between gap-3">
                        <div>
                          <p className="font-mono font-bold text-[#10B981]">{formatRupiah(p.nominal)}</p>
                          <p className="text-slate-500">
                            {formatDateId(p.tanggalBayar)} · {p.metode} {p.catatan ? `· ${p.catatan}` : ''}
                          </p>
                        </div>
                        {p.buktiFoto && (
                          <img
                            src={p.buktiFoto}
                            alt="Bukti transfer"
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-lg object-cover border border-slate-200"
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
                  <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#F59E0B]" />
                    Audit Log Koreksi Petugas
                  </h4>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-1 text-xs">
                    {selectedTx.officerAuditLogs.map((log, i) => (
                      <p key={i} className="text-slate-700">
                        {formatDateId(log.timestamp)}: <strong>{log.previousName}</strong> →{' '}
                        <strong>{log.newName}</strong> ({log.reason})
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {(selectedTx.extensionHistory?.length || 0) > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-[#0A2540]">Riwayat Perpanjangan Sewa</h4>
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs">
                    {selectedTx.extensionHistory.map((ex) => (
                      <div key={ex.id} className="p-2.5 flex items-center justify-between">
                        <span>
                          <strong className="font-mono">{ex.childInvoiceNumber}</strong> (+{ex.durasiHariTambahan} hr, s.d.{' '}
                          {formatDateId(ex.tanggalJatuhTempoBaru)})
                        </span>
                        <span className="font-mono font-bold text-[#0284C7]">{formatRupiah(ex.nominal)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm(`Hapus transaksi ${selectedTx.nomorInvoice}?`)) return;
                  await deleteRecord('transactions', selectedTx.id);
                  setSelectedTxId(null);
                  notify('Transaksi dihapus.', 'info');
                }}
                className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Hapus
              </button>
              <button
                type="button"
                disabled={selectedTx.statusPenyewaan === 'Dibatalkan'}
                onClick={() => openEditTx(selectedTx)}
                className="min-h-[42px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0369A1] disabled:opacity-50"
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
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveTransaction}
            className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-[#172B4D]">
                  {editingTxId ? `Edit ${nomorInvoice}` : `Transaksi Sewa Baru (${nomorInvoice})`}
                </h3>
                <p className="text-xs text-slate-500">Hanya unit berstatus Tersedia yang dapat dipilih</p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Nomor Invoice</label>
                  <input
                    readOnly
                    value={nomorInvoice}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Pelanggan *</label>
                  <select
                    required
                    value={customerId}
                    onChange={(e) => {
                      setCustomerId(e.target.value);
                      const c = data.customers.find((x) => x.id === e.target.value);
                      if (c) setLokasiPenggunaan(c.lokasiPenggunaanDefault || c.alamatKtp || '');
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="">-- Pilih Pelanggan --</option>
                    {data.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nama} ({c.kodePelanggan})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Lokasi Penggunaan Freezer</label>
                  <input
                    value={lokasiPenggunaan}
                    onChange={(e) => setLokasiPenggunaan(e.target.value)}
                    placeholder="Alamat pemasangan freezer..."
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Tanggal Mulai</label>
                  <input
                    type="date"
                    value={tanggalMulai}
                    onChange={(e) => {
                      setTanggalMulai(e.target.value);
                      const end = addDaysIso(e.target.value, durasiHari);
                      setTanggalAkhir(end);
                      setTanggalJatuhTempo(end);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Durasi (Hari)</label>
                  <input
                    type="number"
                    min={1}
                    value={durasiHari}
                    onChange={(e) => {
                      const d = Math.max(1, Number(e.target.value) || 30);
                      setDurasiHari(d);
                      const end = addDaysIso(tanggalMulai, d);
                      setTanggalAkhir(end);
                      setTanggalJatuhTempo(end);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Tanggal Akhir</label>
                  <input
                    type="date"
                    value={tanggalAkhir}
                    onChange={(e) => setTanggalAkhir(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Tanggal Jatuh Tempo</label>
                  <input
                    type="date"
                    value={tanggalJatuhTempo}
                    onChange={(e) => setTanggalJatuhTempo(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {/* Multi-Unit Picker (Strictly statusUnit === 'Tersedia') */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#0A2540]">
                    Unit Freezer dalam Transaksi ({selectedUnits.length})
                  </h4>
                  <select
                    value=""
                    onChange={(e) => handleAddUnitToTx(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-[#0284C7] text-xs font-semibold text-[#0284C7] bg-sky-50/50"
                  >
                    <option value="">+ Tambah Unit Tersedia ({availableUnits.length})</option>
                    {availableUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.kodeUnit} — {u.namaUnit} ({u.kapasitasLiter}L)
                      </option>
                    ))}
                  </select>
                </div>

                {selectedUnits.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-200 p-4 text-center">
                    Pilih minimal satu unit freezer berstatus <strong>Tersedia</strong> dari daftar di atas.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {selectedUnits.map((u, idx) => (
                      <div key={u.id} className="rounded-xl border border-slate-200 p-3.5 bg-[#F8FAFC] space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#172B4D]">
                            <span className="font-mono text-[#0284C7]">{u.kodeUnit}</span> · {u.namaUnit}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedUnits((prev) => prev.filter((x) => x.id !== u.id))}
                            className="text-xs font-semibold text-red-600 hover:underline"
                          >
                            Hapus
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Program Sewa</label>
                            <select
                              value={u.programSewa}
                              onChange={(e) => {
                                const prog = e.target.value as RentalProgram;
                                setSelectedUnits((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, programSewa: prog } : item))
                                );
                              }}
                              className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                            >
                              <option value="Sewa Reguler">Sewa Reguler</option>
                              <option value="Sewa Hak Milik">Sewa Hak Milik</option>
                            </select>
                          </div>

                          {u.programSewa === 'Sewa Hak Milik' && (
                            <>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  Periode SHM (Bulan)
                                </label>
                                <select
                                  value={u.periodeHakMilikBulan}
                                  onChange={(e) =>
                                    setSelectedUnits((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, periodeHakMilikBulan: Number(e.target.value) } : item
                                      )
                                    )
                                  }
                                  className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                                >
                                  {HAK_MILIK_PERIODS.map((m) => (
                                    <option key={m} value={m}>
                                      {m} Bulan
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  Pembayaran Ke-
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={u.periodeHakMilikBulan}
                                  value={u.pembayaranKe}
                                  onChange={(e) =>
                                    setSelectedUnits((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, pembayaranKe: Number(e.target.value) || 1 } : item
                                      )
                                    )
                                  }
                                  className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                                />
                              </div>
                            </>
                          )}

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Harga Sewa Unit (Rp)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={u.hargaSewa}
                              onChange={(e) =>
                                setSelectedUnits((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, hargaSewa: Number(e.target.value) || 0 } : item
                                  )
                                )
                              }
                              className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Costs & Officer */}
              <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Ongkir (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={ongkir}
                    onChange={(e) => setOngkir(Number(e.target.value) || 0)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Deposit (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={deposit}
                    onChange={(e) => setDeposit(Number(e.target.value) || 0)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Diskon (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={diskon}
                    onChange={(e) => setDiskon(Number(e.target.value) || 0)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Status Penyewaan</label>
                  <select
                    value={statusPenyewaan}
                    onChange={(e) => setStatusPenyewaan(e.target.value as RentalStatus)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {RENTAL_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Nama Petugas</label>
                  <input
                    value={namaPetugas}
                    onChange={(e) => setNamaPetugas(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Metode Pembayaran</label>
                  <select
                    value={metodePembayaran}
                    onChange={(e) => setMetodePembayaran(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Tunai">Tunai</option>
                  </select>
                </div>
              </div>

              {editingTxId && originalOfficerName && namaPetugas.trim() !== originalOfficerName && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-amber-800">
                    Alasan Koreksi Nama Petugas (Dicatat di Audit Log)
                  </label>
                  <input
                    value={officerCorrectionReason}
                    onChange={(e) => setOfficerCorrectionReason(e.target.value)}
                    placeholder="Contoh: Salah pilih nama kurir pengirim"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-amber-300 bg-white text-xs"
                  />
                </div>
              )}

              {/* Grand Total Bar */}
              <div className="rounded-xl bg-[#0A2540] text-white p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-sky-200">Total Tagihan Otomatis</p>
                  <p className="text-[11px] text-slate-300">
                    Subtotal {formatRupiah(subtotalSewa)} + Ongkir + Deposit - Diskon
                  </p>
                </div>
                <p className="text-xl font-extrabold font-mono tabular-nums">{formatRupiah(totalTagihan)}</p>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-xl bg-[#0284C7] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#0369A1] disabled:opacity-60"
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
            className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#172B4D]">Catat Pembayaran &amp; Alokasi Unit</h3>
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
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Metode</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Tunai">Tunai</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#0A2540]">
                  Alokasi Pembayaran Parsial per Unit
                </label>
                {selectedTxItems.map((it) => (
                  <div key={it.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 text-xs">
                      <p className="font-bold text-[#172B4D] truncate">{it.kodeUnit} · {it.namaUnit}</p>
                      <p className="text-slate-500">
                        Tagihan {formatRupiah(it.hargaSewa)} · Terbayar {formatRupiah(it.dibayarAlokasi || 0)}
                      </p>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={unitAllocations[it.id] ?? 0}
                      onChange={(e) =>
                        setUnitAllocations((prev) => ({
                          ...prev,
                          [it.id]: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-32 min-h-[40px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono text-right"
                    />
                  </div>
                ))}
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
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-[#10B981] text-white text-sm font-semibold"
              >
                Simpan Pembayaran
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Digital Signatures Modal */}
      {showSigModal && selectedTx && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#172B4D]">Tanda Tangan Digital Transaksi</h3>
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
              <SignaturePad
                label={`Tanda Tangan Petugas (${selectedTx.namaPetugas})`}
                value={sigOfficer}
                onChange={setSigOfficer}
              />
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-xs">
                <p className="font-semibold text-[#172B4D]">Snapshot TTD Permanen Owner</p>
                {settings.ownerSignature ? (
                  <img
                    src={settings.ownerSignature}
                    alt="Tanda tangan owner"
                    className="mt-2 h-14 object-contain bg-white rounded-lg border border-slate-200 px-2"
                  />
                ) : (
                  <p className="text-slate-500 mt-1">
                    Belum diatur. Atur TTD permanen Owner di menu Pengaturan agar otomatis tampil di PDF.
                  </p>
                )}
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSigModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold"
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
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateExtension}
            className="w-full max-w-md bg-white rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#172B4D]">Perpanjangan Sewa</h3>
              <button type="button" onClick={() => setShowExtModal(false)} className="p-2">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Membuat invoice lanjutan baru dari <strong>{selectedTx.nomorInvoice}</strong> dan memperbarui jatuh tempo serta progres cicilan Sewa Hak Milik.
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Tambahan Durasi (Hari)</label>
              <input
                type="number"
                min={1}
                value={extDays}
                onChange={(e) => setExtDays(Number(e.target.value) || 30)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Nominal Tagihan Perpanjangan (Rp)</label>
              <input
                type="number"
                min={0}
                value={extNominal}
                onChange={(e) => setExtNominal(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Catatan</label>
              <input
                value={extNote}
                onChange={(e) => setExtNote(e.target.value)}
                placeholder="Perpanjangan bulan ke-..."
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowExtModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-[#0284C7] text-white text-sm font-semibold"
              >
                Buat Perpanjangan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PDF Preview Modal */}
      {pdfPreviewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPdfPreviewUrl(null)}
        >
          <div
            className="w-full max-w-3xl h-[85vh] bg-white rounded-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-[#172B4D]">Pratinjau Dokumen PDF (A4)</span>
              <button
                type="button"
                onClick={() => setPdfPreviewUrl(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <iframe src={pdfPreviewUrl} title="PDF Preview" className="w-full flex-1 border-0" />
          </div>
        </div>
      )}
    </div>
  );
};
