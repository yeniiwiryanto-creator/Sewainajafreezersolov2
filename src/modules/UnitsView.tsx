import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Crosshair,
  DollarSign,
  Edit3,
  ExternalLink,
  Eye,
  Layers,
  MapPin,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  UNIT_BRAND_PRESETS,
  UNIT_KINDS,
  UNIT_STATUSES,
  type FreezerUnit,
  type RentalProgram,
  type UnitPriceTier,
  type UnitStatus,
} from '../types';
import {
  buildGoogleMapsUrl,
  formatDateId,
  formatRupiah,
  generateId,
  generateUnitCode,
  todayIsoDate,
  toUpperText,
} from '../utils/format';
import {
  getOpenTransactionsForUnit,
  getTransactionDateRange,
  resolveEffectiveRentalStatus,
} from '../utils/unitBookingStatus';
import { PhotoUploader } from '../components/PhotoUploader';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { DecimalInput, NominalInput } from '../components/NumericInput';
import {
  FreezerPlaceholderIcon,
  UnitPhotoUploader,
  type UnitPhotoDraftValue,
} from '../components/UnitPhotoUploader';
import { estimateDataUrlBytes, resolveUnitDisplayPhoto } from '../utils/unitPhotoBgRemove';

const EMPTY_UNIT = (userId: string, existingCodes: string[]): FreezerUnit => ({
  id: generateId('unit'),
  userId,
  kodeUnit: generateUnitCode(existingCodes),
  namaUnit: '',
  jenisUnit: 'Chest Freezer',
  merek: 'Gea',
  model: '',
  nomorSeri: '',
  kapasitasLiter: 0,
  kapasitas: 0,
  kodePelanggan: '',
  namaPelanggan: '',
  owner: 'Internal',
  hargaPembelian: 0,
  cicilanPerBulan: 0,
  jumlahCicilanTotal: 0,
  totalPembayaranCicilan: 0,
  statusInvestasi: 'LIST',
  kategoriSheet: 'Umum',
  statusUnit: 'Tersedia',
  lokasiUnit: 'Gudang Solo',
  kondisiUnit: 'Baik / Dingin Normal',
  gpsLat: null,
  gpsLng: null,
  gpsAccuracy: null,
  fotoSlots: ['', '', '', ''],
  fotoLokasi: ['', ''],
  fotoUnitTransparent: '',
  fotoUnitOriginal: '',
  fotoUnitActiveMode: '',
  fotoUnitBgRemoved: false,
  fotoUnitUpdatedAt: '',
  priceList: [
    { id: generateId('prc'), durasiHari: 30, programSewa: 'Sewa Reguler', harga: 250000, label: 'Bulanan Reguler' },
    { id: generateId('prc'), durasiHari: 30, programSewa: 'Sewa Hak Milik', harga: 400000, label: 'Bulanan Hak Milik' },
  ],
  maintenanceLogs: [],
  catatan: '',
});

const STATUS_COLOR: Record<string, string> = {
  Tersedia: 'text-emerald-400',
  Disewa: 'text-sky-300',
  'Sedang disewa': 'text-sky-300',
  Dipesan: 'text-sky-300',
  'Dalam pengiriman': 'text-sky-300',
  Maintenance: 'text-amber-300',
  Perawatan: 'text-amber-300',
  'Dalam Perbaikan': 'text-amber-300',
  Rusak: 'text-rose-400',
  Hilang: 'text-rose-400',
  Dikembalikan: 'text-slate-300',
  'Tidak Aktif': 'text-slate-400',
};

const STATUS_BADGE: Record<string, string> = {
  Tersedia: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300',
  Disewa: 'bg-sky-500/15 border-sky-400/35 text-sky-300',
  'Sedang disewa': 'bg-sky-500/15 border-sky-400/35 text-sky-300',
  Dipesan: 'bg-sky-500/15 border-sky-400/35 text-sky-300',
  'Dalam pengiriman': 'bg-sky-500/15 border-sky-400/35 text-sky-300',
  Maintenance: 'bg-amber-500/15 border-amber-400/35 text-amber-300',
  Perawatan: 'bg-amber-500/15 border-amber-400/35 text-amber-300',
  'Dalam Perbaikan': 'bg-amber-500/15 border-amber-400/35 text-amber-300',
  Rusak: 'bg-rose-500/15 border-rose-400/35 text-rose-300',
  Hilang: 'bg-rose-500/15 border-rose-400/35 text-rose-300',
  Dikembalikan: 'bg-slate-500/15 border-slate-400/30 text-slate-300',
  'Tidak Aktif': 'bg-slate-500/15 border-slate-400/30 text-slate-400',
};

function getUnitPhotoDraft(u: Partial<FreezerUnit>): UnitPhotoDraftValue {
  return {
    fotoUnitTransparent: u.fotoUnitTransparent || '',
    fotoUnitOriginal: u.fotoUnitOriginal || '',
    fotoUnitActiveMode:
      u.fotoUnitActiveMode === 'original' || u.fotoUnitActiveMode === 'transparent'
        ? u.fotoUnitActiveMode
        : u.fotoUnitTransparent
          ? 'transparent'
          : u.fotoUnitOriginal
            ? 'original'
            : '',
    fotoUnitBgRemoved: Boolean(u.fotoUnitBgRemoved || u.fotoUnitTransparent),
  };
}

export const UnitsView: React.FC = () => {
  const {
    user,
    data,
    upsertRecord,
    deleteRecord,
    navIntent,
    clearNavIntent,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [editingUnit, setEditingUnit] = useState<FreezerUnit | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [brandMode, setBrandMode] = useState<string>('Gea');
  const [deletingTarget, setDeletingTarget] = useState<FreezerUnit | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Detail Unit Modal state
  const [detailUnitId, setDetailUnitId] = useState<string | null>(null);
  const [detailPhotoViewMode, setDetailPhotoViewMode] = useState<'active' | 'original'>('active');

  // Dedicated Per-Unit Quick Upload Foto Modal state
  const [photoModalUnitId, setPhotoModalUnitId] = useState<string | null>(null);
  const [photoModalDraft, setPhotoModalDraft] = useState<UnitPhotoDraftValue>({
    fotoUnitTransparent: '',
    fotoUnitOriginal: '',
    fotoUnitActiveMode: '',
    fotoUnitBgRemoved: false,
  });
  const [savingPhotoModal, setSavingPhotoModal] = useState(false);

  // Price tier quick add state
  const [tierDays, setTierDays] = useState(0);
  const [tierProgram, setTierProgram] = useState<RentalProgram>('Sewa Reguler');
  const [tierPrice, setTierPrice] = useState(0);
  const [tierLabel, setTierLabel] = useState('');

  const detailUnit = useMemo(
    () => (detailUnitId ? data.freezer_units.find((u) => u.id === detailUnitId) || null : null),
    [detailUnitId, data.freezer_units]
  );

  const photoModalUnit = useMemo(
    () => (photoModalUnitId ? data.freezer_units.find((u) => u.id === photoModalUnitId) || null : null),
    [photoModalUnitId, data.freezer_units]
  );

  const resolveBrandMode = (merek?: string) => {
    const clean = (merek || '').trim();
    if (!clean) return 'Gea';
    const matched = UNIT_BRAND_PRESETS.find((b) => b.toLowerCase() === clean.toLowerCase());
    return matched || '__custom__';
  };

  const handledNavIntentRef = React.useRef<object | null>(null);

  // Handle navigation intents from Dashboard
  useEffect(() => {
    if (!navIntent || navIntent.tab !== 'units') return;
    if (handledNavIntentRef.current === navIntent) return;
    handledNavIntentRef.current = navIntent;
    if (navIntent.action?.startsWith('filter:')) {
      setStatusFilter(navIntent.action.replace('filter:', ''));
    } else if (navIntent.entityId) {
      const found = data.freezer_units.find((u) => u.id === navIntent.entityId);
      if (found) {
        setDetailUnitId(found.id);
        setDetailPhotoViewMode('active');
      }
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent, data.freezer_units]);

  const upcomingBookingsByUnitId = useMemo(() => {
    const todayIso = todayIsoDate();
    const map = new Map<string, ReturnType<typeof getOpenTransactionsForUnit>>();
    for (const u of data.freezer_units) {
      const openTxs = getOpenTransactionsForUnit({
        unitId: u.id,
        transactions: data.transactions,
        items: data.transaction_unit_items,
        returns: data.freezer_returns,
      }).filter((tx) => resolveEffectiveRentalStatus(tx, todayIso) === 'Booking');
      if (openTxs.length > 0) {
        map.set(u.id, openTxs);
      }
    }
    return map;
  }, [data.freezer_units, data.transactions, data.transaction_unit_items, data.freezer_returns]);

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.freezer_units.filter((u) => {
      if (statusFilter === 'Disewa') {
        if (!['Disewa', 'Sedang disewa', 'Dalam pengiriman'].includes(u.statusUnit)) return false;
      } else if (statusFilter === 'Dipesan') {
        const hasUpcoming = (upcomingBookingsByUnitId.get(u.id)?.length || 0) > 0;
        if (u.statusUnit !== 'Dipesan' && !hasUpcoming) return false;
      } else if (statusFilter === 'Maintenance') {
        if (!['Maintenance', 'Perawatan', 'Dalam Perbaikan', 'Rusak'].includes(u.statusUnit)) return false;
      } else if (statusFilter !== 'ALL' && u.statusUnit !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        u.kodeUnit.toLowerCase().includes(q) ||
        u.namaUnit.toLowerCase().includes(q) ||
        (u.merek || '').toLowerCase().includes(q) ||
        (u.lokasiUnit || '').toLowerCase().includes(q) ||
        (u.owner || '').toLowerCase().includes(q)
      );
    });
  }, [data.freezer_units, search, statusFilter, upcomingBookingsByUnitId]);

  const openCreate = () => {
    const fresh = EMPTY_UNIT(
      user?.uid || '',
      data.freezer_units.map((u) => u.kodeUnit)
    );
    setEditingUnit(fresh);
    setBrandMode('Gea');
    setTierDays(0);
    setTierPrice(0);
    setTierLabel('');
    setIsNew(true);
  };

  const openEdit = (u: FreezerUnit) => {
    const safeCapacity = Number(u.kapasitasLiter ?? u.kapasitas) || 0;
    setEditingUnit({
      ...u,
      kapasitasLiter: safeCapacity,
      kapasitas: Number(u.kapasitas ?? safeCapacity) || 0,
      kodePelanggan: u.kodePelanggan ?? '',
      namaPelanggan: u.namaPelanggan ?? '',
      fotoSlots: [u.fotoSlots?.[0] || '', u.fotoSlots?.[1] || '', u.fotoSlots?.[2] || '', u.fotoSlots?.[3] || ''],
      fotoUnitTransparent: u.fotoUnitTransparent || '',
      fotoUnitOriginal: u.fotoUnitOriginal || '',
      fotoUnitActiveMode: u.fotoUnitActiveMode || (u.fotoUnitTransparent ? 'transparent' : u.fotoUnitOriginal ? 'original' : ''),
      fotoUnitBgRemoved: Boolean(u.fotoUnitBgRemoved || u.fotoUnitTransparent),
      fotoUnitUpdatedAt: u.fotoUnitUpdatedAt || '',
      priceList: u.priceList || [],
      maintenanceLogs: u.maintenanceLogs || [],
    });
    setBrandMode(resolveBrandMode(u.merek));
    setTierDays(0);
    setTierPrice(0);
    setTierLabel('');
    setIsNew(false);
  };

  const openDetail = (u: FreezerUnit) => {
    setDetailUnitId(u.id);
    setDetailPhotoViewMode('active');
  };

  const openQuickPhotoModal = (u: FreezerUnit) => {
    setPhotoModalUnitId(u.id);
    setPhotoModalDraft(getUnitPhotoDraft(u));
  };

  const syncDeterministicPhotoMeta = async (unitId: string, transparent: string, original: string) => {
    if (!user?.uid) return;
    const activeDataUrl = transparent || original;
    const metaId = `unit_photo_${unitId}`;
    if (!activeDataUrl) {
      await deleteRecord('photo_metadata', metaId).catch(() => {});
      return;
    }
    const mimeMatch = activeDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    const detectedMime = mimeMatch ? mimeMatch[1] : transparent ? 'image/webp' : 'image/jpeg';
    await upsertRecord('photo_metadata', {
      id: metaId,
      userId: user.uid,
      entityType: 'freezer_unit_primary',
      entityId: unitId,
      slotName: transparent ? 'Foto Utama Transparan (Terkompresi)' : 'Foto Utama Original (Terkompresi)',
      mimeType: detectedMime,
      sizeBytes: estimateDataUrlBytes(activeDataUrl),
      width: 0,
      height: 0,
    }).catch(() => {});
  };

  const handleSaveQuickPhotoModal = async () => {
    if (!photoModalUnit) return;
    setSavingPhotoModal(true);
    try {
      const nowIso = new Date().toISOString();
      const updated: FreezerUnit = {
        ...photoModalUnit,
        fotoUnitTransparent: photoModalDraft.fotoUnitTransparent || '',
        fotoUnitOriginal: photoModalDraft.fotoUnitOriginal || '',
        fotoUnitActiveMode: photoModalDraft.fotoUnitActiveMode || '',
        fotoUnitBgRemoved: Boolean(photoModalDraft.fotoUnitBgRemoved && photoModalDraft.fotoUnitTransparent),
        fotoUnitUpdatedAt: photoModalDraft.fotoUnitTransparent || photoModalDraft.fotoUnitOriginal ? nowIso : '',
      };
      await upsertRecord('freezer_units', updated);
      await syncDeterministicPhotoMeta(
        updated.id,
        updated.fotoUnitTransparent || '',
        updated.fotoUnitOriginal || ''
      );
      setPhotoModalUnitId(null);
      notify(
        updated.fotoUnitTransparent || updated.fotoUnitOriginal
          ? `Foto unit ${updated.kodeUnit} berhasil disimpan & disinkronkan.`
          : `Foto utama unit ${updated.kodeUnit} dihapus.`,
        'success'
      );
    } catch (err) {
      // Old photo stays untouched in database if save fails
      notify(
        err instanceof Error ? err.message : 'Gagal menyimpan foto unit. Foto sebelumnya tetap aman.',
        'error'
      );
    } finally {
      setSavingPhotoModal(false);
    }
  };

  const handleCaptureGps = () => {
    if (!editingUnit) return;
    if (!navigator.geolocation) {
      notify('Browser tidak mendukung GPS Geolocation.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setEditingUnit((prev) =>
          prev
            ? {
                ...prev,
                gpsLat: pos.coords.latitude,
                gpsLng: pos.coords.longitude,
                gpsAccuracy: Math.round(pos.coords.accuracy),
              }
            : prev
        );
        notify(`GPS berhasil direkam (akurasi ±${Math.round(pos.coords.accuracy)}m).`, 'success');
      },
      (err) => notify(`Gagal mengambil GPS: ${err.message}`, 'error'),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUnit) return;
    const kodeClean = editingUnit.kodeUnit.trim();
    const namaClean = editingUnit.namaUnit.trim();
    if (!kodeClean || !namaClean) {
      notify('Kode Unit dan Nama Unit wajib diisi.', 'error');
      return;
    }
    // Unique kodeUnit check
    const duplicate = data.freezer_units.find(
      (u) => u.id !== editingUnit.id && u.kodeUnit.trim().toLowerCase() === kodeClean.toLowerCase()
    );
    if (duplicate) {
      notify(`Kode Unit "${kodeClean}" sudah digunakan oleh unit lain.`, 'error');
      return;
    }

    setSaving(true);
    try {
      const existingUnit = !isNew
        ? data.freezer_units.find((u) => u.id === editingUnit.id)
        : undefined;
      const numericKapasitas = Number(editingUnit.kapasitasLiter ?? editingUnit.kapasitas) || 0;
      const nowIso = new Date().toISOString();
      const hasPrimaryPhoto = Boolean(editingUnit.fotoUnitTransparent || editingUnit.fotoUnitOriginal);
      const photoChanged =
        editingUnit.fotoUnitTransparent !== existingUnit?.fotoUnitTransparent ||
        editingUnit.fotoUnitOriginal !== existingUnit?.fotoUnitOriginal ||
        editingUnit.fotoUnitActiveMode !== existingUnit?.fotoUnitActiveMode;

      const payload: FreezerUnit = {
        ...(existingUnit || {}),
        ...editingUnit,
        kodeUnit: toUpperText(kodeClean),
        namaUnit: toUpperText(namaClean),
        merek: toUpperText(editingUnit.merek),
        model: toUpperText(editingUnit.model),
        nomorSeri: toUpperText(editingUnit.nomorSeri),
        owner: toUpperText(editingUnit.owner),
        kategoriSheet: toUpperText(editingUnit.kategoriSheet),
        lokasiUnit: toUpperText(editingUnit.lokasiUnit),
        kondisiUnit: toUpperText(editingUnit.kondisiUnit),
        catatan: toUpperText(editingUnit.catatan),
        priceList: (editingUnit.priceList || []).map((t) => ({
          ...t,
          label: toUpperText(t.label),
        })),
        kapasitasLiter: numericKapasitas,
        kapasitas: Number(editingUnit.kapasitas ?? numericKapasitas) || 0,
        kodePelanggan: toUpperText(editingUnit.kodePelanggan ?? existingUnit?.kodePelanggan ?? ''),
        namaPelanggan: toUpperText(editingUnit.namaPelanggan ?? existingUnit?.namaPelanggan ?? ''),
        fotoSlots: (editingUnit.fotoSlots || []).filter(Boolean).slice(0, 4),
        fotoUnitTransparent: editingUnit.fotoUnitTransparent || '',
        fotoUnitOriginal: editingUnit.fotoUnitOriginal || '',
        fotoUnitActiveMode: editingUnit.fotoUnitActiveMode || '',
        fotoUnitBgRemoved: Boolean(editingUnit.fotoUnitBgRemoved && editingUnit.fotoUnitTransparent),
        fotoUnitUpdatedAt: photoChanged
          ? hasPrimaryPhoto
            ? nowIso
            : ''
          : editingUnit.fotoUnitUpdatedAt || existingUnit?.fotoUnitUpdatedAt || '',
        ...(existingUnit?.clientCreatedAt
          ? { clientCreatedAt: existingUnit.clientCreatedAt }
          : editingUnit.clientCreatedAt
            ? { clientCreatedAt: editingUnit.clientCreatedAt }
            : {}),
      };

      await upsertRecord('freezer_units', payload);
      if (photoChanged) {
        await syncDeterministicPhotoMeta(
          payload.id,
          payload.fotoUnitTransparent || '',
          payload.fotoUnitOriginal || ''
        );
      }
      setEditingUnit(null);
      notify(isNew ? 'Unit freezer berhasil ditambahkan.' : 'Data unit freezer diperbarui.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan unit.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (u: FreezerUnit) => {
    setDeletingTarget(u);
  };

  const confirmDeleteUnit = async () => {
    if (!deletingTarget) return;
    setDeleting(true);
    try {
      await deleteRecord('freezer_units', deletingTarget.id);
      await deleteRecord('photo_metadata', `unit_photo_${deletingTarget.id}`).catch(() => {});
      if (editingUnit?.id === deletingTarget.id) {
        setEditingUnit(null);
      }
      if (detailUnitId === deletingTarget.id) {
        setDetailUnitId(null);
      }
      notify(`Unit ${deletingTarget.kodeUnit} berhasil dihapus.`, 'success');
      setDeletingTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus unit freezer.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const addPriceTier = () => {
    if (!editingUnit) return;
    const price = Number(tierPrice) || 0;
    const days = Number(tierDays) > 0 ? Number(tierDays) : 30;
    if (price <= 0) {
      notify('Masukkan nominal harga sewa terlebih dahulu.', 'warning');
      return;
    }
    const tier: UnitPriceTier = {
      id: generateId('prc'),
      durasiHari: days,
      programSewa: tierProgram,
      harga: price,
      label: toUpperText(tierLabel) || toUpperText(`${days} HARI (${tierProgram})`),
    };
    setEditingUnit((prev) =>
      prev ? { ...prev, priceList: [...(prev.priceList || []), tier] } : prev
    );
    setTierDays(0);
    setTierPrice(0);
    setTierLabel('');
  };

  return (
    <div className="space-y-5">
      {/* Header & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#F8FAFC] tracking-tight">
            Data Unit Freezer
          </h2>
          <p className="text-xs sm:text-sm text-[#94A3B8] mt-0.5">
            Total {data.freezer_units.length} unit inventaris · Foto individual &amp; AI Remove Background PNG Transparan
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-[0_0_18px_rgba(56,189,248,0.3)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Tambah Unit
        </button>
      </div>

      {/* Filter & Search */}
      <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-slate-400/16 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_28px_rgba(0,0,0,0.35)] p-3.5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode unit, nama, merek, owner, atau lokasi..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-400/20 bg-[#0B1220] text-sm text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {[
            'ALL',
            'Tersedia',
            'Disewa',
            'Maintenance',
            'Hilang',
            ...UNIT_STATUSES.filter((s) => !['Tersedia', 'Disewa', 'Maintenance', 'Hilang'].includes(s)),
          ].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                statusFilter === st
                  ? 'bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 text-white shadow-[0_0_14px_rgba(56,189,248,0.3)]'
                  : 'bg-[#131F35] border border-slate-400/15 text-[#94A3B8] hover:border-sky-400/35 hover:text-[#F8FAFC]'
              }`}
            >
              {st === 'ALL' ? 'Semua Status' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Units List */}
      {filteredUnits.length === 0 ? (
        <div className="rounded-2xl bg-[#111B2E]/85 border border-dashed border-sky-400/30 p-8 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#131F35] border border-sky-400/20 flex items-center justify-center mb-3">
            <FreezerPlaceholderIcon className="w-9 h-9" />
          </div>
          <p className="text-sm font-semibold text-white">Belum ada unit freezer pada filter ini</p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Tambahkan unit baru atau impor dari Excel/CSV melalui menu Pengaturan.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tambah Unit Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredUnits.map((u) => {
            const photo = resolveUnitDisplayPhoto(u);
            const defaultPrice = u.priceList?.[0];
            return (
              <div
                key={u.id}
                className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-slate-400/16 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_10px_24px_rgba(0,0,0,0.34)] p-4 flex flex-col justify-between gap-3 hover:border-sky-400/40 transition-all"
              >
                {/* Clickable main body opens Detail Unit */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openDetail(u)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openDetail(u);
                    }
                  }}
                  className="flex items-center gap-3.5 cursor-pointer group text-left"
                >
                  {/* Transparent Freezer Photo Thumbnail (object-contain, full object, subtle shadow, no white box) */}
                  <div className="w-[88px] h-[88px] sm:w-[96px] sm:h-[96px] rounded-xl bg-[#0D1628]/70 border border-slate-400/10 shrink-0 flex items-center justify-center p-1.5 overflow-hidden relative group-hover:border-sky-400/35 transition-colors">
                    {photo.src ? (
                      <img
                        src={photo.src}
                        alt={u.namaUnit}
                        referrerPolicy="no-referrer"
                        className={`max-w-full max-h-full w-auto h-auto object-contain transition-transform duration-200 group-hover:scale-[1.03] ${
                          photo.isTransparent
                            ? 'drop-shadow-[0_8px_12px_rgba(0,0,0,0.6)]'
                            : 'rounded-lg'
                        }`}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <FreezerPlaceholderIcon className="w-11 h-11 opacity-85" />
                        <span className="text-[10px] font-mono font-semibold text-sky-300/75 tabular-nums">
                          {u.kapasitasLiter || 0}L
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-sky-300">{u.kodeUnit}</span>
                      <span className="text-slate-600">·</span>
                      <span className={`font-semibold ${STATUS_COLOR[u.statusUnit] || 'text-slate-300'}`}>
                        {u.statusUnit}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#F8FAFC] truncate mt-0.5 group-hover:text-sky-200 transition-colors">
                      {u.namaUnit}
                    </h3>
                    <p className="text-xs text-slate-300 truncate mt-0.5">
                      {u.jenisUnit} · {u.merek || '-'} {u.model || ''} · {u.kapasitasLiter || 0} L
                    </p>
                    <p className="text-xs text-[#94A3B8] truncate mt-0.5">
                      Lokasi: {u.lokasiUnit || '-'} · Owner: {u.owner || '-'}
                    </p>
                    {(() => {
                      const nextBooking = upcomingBookingsByUnitId.get(u.id)?.[0];
                      if (!nextBooking) return null;
                      const range = getTransactionDateRange(nextBooking);
                      return (
                        <p className="text-[11px] font-medium text-amber-300/95 truncate mt-1">
                          Terjadwal Pesan: {formatDateId(range.start)} s.d. {formatDateId(range.end)}
                        </p>
                      );
                    })()}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-400/12 flex items-center justify-between gap-2 text-xs">
                  <div className="font-mono tabular-nums text-sky-200 truncate">
                    {defaultPrice
                      ? `${formatRupiah(defaultPrice.harga)} / ${defaultPrice.durasiHari}hr`
                      : 'Tarif sewa belum diatur'}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openQuickPhotoModal(u)}
                      title={photo.src ? 'Ganti Foto Unit' : 'Upload Foto Unit'}
                      className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                        photo.src
                          ? 'border-sky-400/35 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                          : 'border-sky-400/40 bg-gradient-to-r from-sky-500/25 to-blue-600/25 text-sky-200 hover:from-sky-500/35 hover:to-blue-600/35'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{photo.src ? 'Foto' : 'Upload'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDetail(u)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-400/20 bg-[#131F35] text-slate-200 hover:border-sky-400/35 hover:text-sky-200 flex items-center justify-center cursor-pointer"
                      aria-label="Lihat detail unit"
                      title="Detail Unit"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    {typeof u.gpsLat === 'number' && typeof u.gpsLng === 'number' && (
                      <a
                        href={buildGoogleMapsUrl(u.gpsLat, u.gpsLng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] min-w-[38px] rounded-lg border border-sky-400/30 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 flex items-center justify-center"
                        aria-label="Buka Google Maps"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(u)}
                      className="min-h-[38px] px-2.5 rounded-lg border border-slate-400/20 bg-[#131F35] text-[#F8FAFC] font-semibold inline-flex items-center gap-1 hover:border-sky-400/35 hover:bg-[#192845] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(u)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:text-rose-200 hover:bg-rose-500/25 flex items-center justify-center cursor-pointer"
                      aria-label="Hapus unit"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* DETAIL UNIT MODAL */}
      {detailUnit && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setDetailUnitId(null)}
        >
          {(() => {
            const photo = resolveUnitDisplayPhoto(detailUnit);
            const showOriginalOverride =
              detailPhotoViewMode === 'original' && Boolean(detailUnit.fotoUnitOriginal);
            const displaySrc = showOriginalOverride ? detailUnit.fotoUnitOriginal || '' : photo.src;
            const displayIsTransparent = !showOriginalOverride && photo.isTransparent;

            return (
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-2xl bg-[#111B2E] text-[#F8FAFC] border border-slate-400/20 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_65px_rgba(0,0,0,0.75)]"
              >
                {/* Modal Header */}
                <div className="px-5 py-4 border-b border-slate-400/15 bg-[#0B1220] flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-sky-300">
                        {detailUnit.kodeUnit}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                          STATUS_BADGE[detailUnit.statusUnit] ||
                          'bg-slate-500/15 border-slate-400/30 text-slate-300'
                        }`}
                      >
                        {detailUnit.statusUnit}
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold text-[#F8FAFC] truncate mt-0.5">
                      {detailUnit.namaUnit}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailUnitId(null)}
                    className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/10 hover:text-white cursor-pointer"
                    aria-label="Tutup detail unit"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  {/* Large Transparent Freezer Hero Showcase */}
                  <div className="rounded-2xl border border-slate-400/15 bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.12)_0%,rgba(11,18,32,0.92)_72%)] p-5 flex flex-col items-center justify-center min-h-[250px] sm:min-h-[290px] relative">
                    {displaySrc ? (
                      <img
                        src={displaySrc}
                        alt={detailUnit.namaUnit}
                        referrerPolicy="no-referrer"
                        className={`max-h-[250px] sm:max-h-[280px] max-w-full w-auto h-auto object-contain ${
                          displayIsTransparent
                            ? 'drop-shadow-[0_18px_28px_rgba(0,0,0,0.68)]'
                            : 'rounded-xl'
                        }`}
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-center py-6">
                        <FreezerPlaceholderIcon className="w-20 h-20 opacity-85" />
                        <p className="text-xs font-semibold text-[#94A3B8]">
                          Belum ada foto unit freezer yang diunggah
                        </p>
                      </div>
                    )}

                    {/* Compare toggle & upload CTA inside hero */}
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      {detailUnit.fotoUnitOriginal && detailUnit.fotoUnitTransparent && (
                        <button
                          type="button"
                          onClick={() =>
                            setDetailPhotoViewMode((m) => (m === 'active' ? 'original' : 'active'))
                          }
                          className="min-h-[36px] px-3 rounded-lg border border-slate-400/25 bg-[#131F35]/90 hover:border-sky-400/45 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          {showOriginalOverride
                            ? 'Tampilkan PNG Transparan'
                            : 'Lihat Foto Original'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openQuickPhotoModal(detailUnit)}
                        className="min-h-[36px] px-3 rounded-lg border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        {displaySrc ? 'Ganti / Remove BG Foto' : 'Upload Foto Unit'}
                      </button>
                    </div>
                  </div>

                  {/* Unit Specs Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl bg-[#0B1220] border border-slate-400/15 p-3">
                      <p className="text-[10px] font-semibold text-[#94A3B8]">Kode Unit</p>
                      <p className="text-sm font-mono font-bold text-sky-300 mt-0.5">
                        {detailUnit.kodeUnit}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#0B1220] border border-slate-400/15 p-3">
                      <p className="text-[10px] font-semibold text-[#94A3B8]">Jenis &amp; Tipe</p>
                      <p className="text-xs sm:text-sm font-bold text-[#F8FAFC] mt-0.5">
                        {detailUnit.jenisUnit || '-'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#0B1220] border border-slate-400/15 p-3">
                      <p className="text-[10px] font-semibold text-[#94A3B8]">Merek &amp; Model</p>
                      <p className="text-xs sm:text-sm font-bold text-[#F8FAFC] mt-0.5">
                        {[detailUnit.merek, detailUnit.model].filter(Boolean).join(' ') || '-'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#0B1220] border border-slate-400/15 p-3">
                      <p className="text-[10px] font-semibold text-[#94A3B8]">Kapasitas</p>
                      <p className="text-sm font-mono font-bold text-[#F8FAFC] tabular-nums mt-0.5">
                        {detailUnit.kapasitasLiter || 0} Liter
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#0B1220] border border-slate-400/15 p-3">
                      <p className="text-[10px] font-semibold text-[#94A3B8] flex items-center gap-1">
                        <UserIcon className="w-3 h-3 text-sky-400" />
                        Owner
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-[#F8FAFC] mt-0.5 truncate">
                        {detailUnit.owner || '-'}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#0B1220] border border-slate-400/15 p-3">
                      <p className="text-[10px] font-semibold text-[#94A3B8]">Status Unit</p>
                      <p
                        className={`text-xs sm:text-sm font-bold mt-0.5 ${
                          STATUS_COLOR[detailUnit.statusUnit] || 'text-[#F8FAFC]'
                        }`}
                      >
                        {detailUnit.statusUnit}
                      </p>
                    </div>
                  </div>

                  {/* Location & Condition */}
                  <div className="rounded-xl bg-[#0B1220] border border-slate-400/15 p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold text-[#94A3B8] flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-sky-400" />
                          Lokasi Unit
                        </p>
                        <p className="text-sm font-semibold text-[#F8FAFC] mt-0.5">
                          {detailUnit.lokasiUnit || '-'}
                        </p>
                      </div>
                      {typeof detailUnit.gpsLat === 'number' && typeof detailUnit.gpsLng === 'number' && (
                        <a
                          href={buildGoogleMapsUrl(detailUnit.gpsLat, detailUnit.gpsLng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[36px] px-3 rounded-lg border border-sky-400/35 bg-sky-500/15 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-500/25 shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Peta
                        </a>
                      )}
                    </div>
                    {detailUnit.nomorSeri && (
                      <p className="text-xs text-[#94A3B8]">
                        Nomor Seri: <span className="font-mono text-slate-200">{detailUnit.nomorSeri}</span>
                      </p>
                    )}
                    {detailUnit.kondisiUnit && (
                      <p className="text-xs text-[#94A3B8]">
                        Kondisi: <span className="text-slate-200">{detailUnit.kondisiUnit}</span>
                      </p>
                    )}
                    {detailUnit.catatan && (
                      <p className="text-xs text-[#94A3B8] pt-1 border-t border-slate-400/10">
                        Catatan: <span className="text-slate-200">{detailUnit.catatan}</span>
                      </p>
                    )}
                  </div>

                  {/* Harga Sewa */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                      <DollarSign className="w-4 h-4" />
                      Daftar Harga Sewa Unit
                    </h4>
                    {(detailUnit.priceList || []).length === 0 ? (
                      <p className="text-xs text-[#94A3B8] rounded-xl bg-[#0B1220] border border-slate-400/15 p-3">
                        Tarif sewa belum diatur.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-400/12 rounded-xl bg-[#0B1220] border border-slate-400/15 overflow-hidden">
                        {detailUnit.priceList.map((tier) => (
                          <div
                            key={tier.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-[#F8FAFC]">{tier.programSewa}</p>
                              <p className="text-[11px] text-[#94A3B8]">
                                {tier.label || `${tier.durasiHari} Hari`} ·{' '}
                                <span className="font-mono">{tier.durasiHari} hari</span>
                              </p>
                            </div>
                            <span className="font-mono font-bold text-sm text-sky-300 tabular-nums shrink-0">
                              {formatRupiah(tier.harga)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="px-5 py-3.5 border-t border-slate-400/15 bg-[#0B1220] flex items-center justify-between gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDetailUnitId(null)}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-400/20 bg-[#131F35] text-xs font-semibold text-slate-200 hover:bg-[#1B2B47] cursor-pointer"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailUnit;
                      setDetailUnitId(null);
                      openEdit(target);
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_0_16px_rgba(56,189,248,0.28)] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Unit Ini
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* DEDICATED QUICK UPLOAD & AI REMOVE BACKGROUND MODAL PER UNIT */}
      {photoModalUnit && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => !savingPhotoModal && setPhotoModalUnitId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_65px_rgba(0,0,0,0.8)]"
          >
            <div className="px-5 py-4 border-b border-slate-400/15 bg-[#0B1220] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#F8FAFC] flex items-center gap-2 truncate">
                  <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                  Foto Unit {photoModalUnit.kodeUnit}
                </h3>
                <p className="text-xs text-[#94A3B8] truncate">
                  {photoModalUnit.namaUnit} · ID: {photoModalUnit.id}
                </p>
              </div>
              <button
                type="button"
                disabled={savingPhotoModal}
                onClick={() => setPhotoModalUnitId(null)}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Tutup modal foto"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              <UnitPhotoUploader
                key={photoModalUnit.id}
                unitLabel={`${photoModalUnit.kodeUnit} — ${photoModalUnit.namaUnit}`}
                value={photoModalDraft}
                onChange={setPhotoModalDraft}
                onError={(msg) => notify(msg, 'warning')}
                onSuccess={(msg) => notify(msg, 'success')}
              />
            </div>

            <div className="px-5 py-3.5 border-t border-slate-400/15 bg-[#0B1220] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                disabled={savingPhotoModal}
                onClick={() => setPhotoModalUnitId(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-400/20 bg-[#131F35] text-xs font-semibold text-slate-200 hover:bg-[#1A2945] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingPhotoModal}
                onClick={handleSaveQuickPhotoModal}
                className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-[0_0_16px_rgba(56,189,248,0.3)] disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingPhotoModal ? 'Menyimpan...' : 'Simpan Foto Unit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Unit Form Modal (Tambah Unit & Edit Unit) */}
      {editingUnit && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_65px_rgba(0,0,0,0.7)]"
          >
            <div className="px-5 py-4 border-b border-slate-400/15 bg-[#0B1220] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-white">
                  {isNew ? 'Tambah Unit Freezer Baru' : `Edit Unit ${editingUnit.kodeUnit}`}
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  {isNew
                    ? 'Kode unit unik terisi otomatis. Unggah foto unit (AI Remove BG), lengkapi spesifikasi & tarif sewa.'
                    : 'Perbarui foto unit, spesifikasi, daftar harga sewa, dan informasi unit.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUnit(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Primary Individual Unit Photo + AI Remove Background (Tampil di TAMBAH & EDIT UNIT) */}
              <UnitPhotoUploader
                key={editingUnit.id}
                unitLabel={editingUnit.kodeUnit}
                value={getUnitPhotoDraft(editingUnit)}
                onChange={(nextPhoto) =>
                  setEditingUnit((prev) =>
                    prev
                      ? {
                          ...prev,
                          fotoUnitTransparent: nextPhoto.fotoUnitTransparent,
                          fotoUnitOriginal: nextPhoto.fotoUnitOriginal,
                          fotoUnitActiveMode: nextPhoto.fotoUnitActiveMode,
                          fotoUnitBgRemoved: nextPhoto.fotoUnitBgRemoved,
                        }
                      : prev
                  )
                }
                onError={(msg) => notify(msg, 'warning')}
                onSuccess={(msg) => notify(msg, 'success')}
              />

              {/* Identitas & Spesifikasi */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-sky-100">
                      Kode Unit (Unik Otomatis) *
                    </label>
                    {isNew && (
                      <span className="text-[10px] font-semibold text-sky-300">Auto-Sistem</span>
                    )}
                  </div>
                  <input
                    required
                    readOnly={isNew}
                    maxLength={64}
                    value={editingUnit.kodeUnit}
                    onChange={(e) =>
                      setEditingUnit((prev) => (prev ? { ...prev, kodeUnit: e.target.value } : prev))
                    }
                    placeholder="FRZ-SOC-0001"
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono font-bold ${
                      isNew
                        ? 'border-slate-400/20 bg-[#0B1220] text-sky-300'
                        : 'border-slate-400/20 bg-[#0B1220] text-white'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Nama Unit *</label>
                  <input
                    required
                    maxLength={200}
                    value={editingUnit.namaUnit}
                    onChange={(e) =>
                      setEditingUnit((prev) => (prev ? { ...prev, namaUnit: e.target.value } : prev))
                    }
                    placeholder="Contoh: Gea AB-318R 300L"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Jenis Unit</label>
                  <select
                    value={editingUnit.jenisUnit}
                    onChange={(e) =>
                      setEditingUnit((prev) =>
                        prev ? { ...prev, jenisUnit: e.target.value as FreezerUnit['jenisUnit'] } : prev
                      )
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
                  >
                    {UNIT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Status Unit</label>
                  <select
                    value={editingUnit.statusUnit}
                    onChange={(e) =>
                      setEditingUnit((prev) =>
                        prev ? { ...prev, statusUnit: e.target.value as UnitStatus } : prev
                      )
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
                  >
                    {UNIT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Merek Unit</label>
                  <select
                    value={brandMode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBrandMode(val);
                      if (val === '__custom__') {
                        setEditingUnit((prev) => {
                          if (!prev) return prev;
                          const isPreset = UNIT_BRAND_PRESETS.some(
                            (b) => b.toLowerCase() === (prev.merek || '').toLowerCase()
                          );
                          return { ...prev, merek: isPreset ? '' : prev.merek };
                        });
                      } else {
                        setEditingUnit((prev) => (prev ? { ...prev, merek: val } : prev));
                      }
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
                  >
                    {UNIT_BRAND_PRESETS.map((brand) => (
                      <option key={brand} value={brand}>
                        {brand}
                      </option>
                    ))}
                    <option value="__custom__">+ Tambah Merek Sendiri</option>
                  </select>
                  {brandMode === '__custom__' && (
                    <input
                      maxLength={120}
                      value={editingUnit.merek}
                      onChange={(e) =>
                        setEditingUnit((prev) => (prev ? { ...prev, merek: e.target.value } : prev))
                      }
                      placeholder="Ketik nama merek unit..."
                      className="mt-2 w-full min-h-[42px] px-3 rounded-xl border border-sky-400/50 text-sm bg-sky-500/15 text-white placeholder:text-slate-400"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Model</label>
                  <input
                    maxLength={120}
                    value={editingUnit.model}
                    onChange={(e) =>
                      setEditingUnit((prev) => (prev ? { ...prev, model: e.target.value } : prev))
                    }
                    placeholder="AB-318-R"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Nomor Seri</label>
                  <input
                    maxLength={120}
                    value={editingUnit.nomorSeri}
                    onChange={(e) =>
                      setEditingUnit((prev) => (prev ? { ...prev, nomorSeri: e.target.value } : prev))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Kapasitas (Liter)</label>
                  <NominalInput
                    value={editingUnit.kapasitasLiter}
                    onChange={(val) =>
                      setEditingUnit((prev) =>
                        prev ? { ...prev, kapasitasLiter: val, kapasitas: val } : prev
                      )
                    }
                    placeholder="Contoh: 200"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Owner / Investor</label>
                  <input
                    maxLength={120}
                    value={editingUnit.owner}
                    onChange={(e) =>
                      setEditingUnit((prev) => (prev ? { ...prev, owner: e.target.value } : prev))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-sky-100 mb-1">Kategori Sheet</label>
                  <input
                    maxLength={120}
                    value={editingUnit.kategoriSheet}
                    onChange={(e) =>
                      setEditingUnit((prev) => (prev ? { ...prev, kategoriSheet: e.target.value } : prev))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm"
                  />
                </div>
              </div>

              {/* Lokasi, Kondisi & GPS + 4 Slot Dokumentasi Tambahan (saat Edit Unit) */}
              {!isNew && (
                <>
                  <div className="pt-4 border-t border-slate-400/15 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-sky-300">Lokasi, Kondisi &amp; GPS Pemasangan</h4>
                      <button
                        type="button"
                        onClick={handleCaptureGps}
                        className="min-h-[40px] px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        Ambil GPS
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-sky-100 mb-1">Lokasi Unit</label>
                        <input
                          maxLength={500}
                          value={editingUnit.lokasiUnit}
                          onChange={(e) =>
                            setEditingUnit((prev) => (prev ? { ...prev, lokasiUnit: e.target.value } : prev))
                          }
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-sky-100 mb-1">Kondisi Unit</label>
                        <input
                          maxLength={300}
                          value={editingUnit.kondisiUnit}
                          onChange={(e) =>
                            setEditingUnit((prev) => (prev ? { ...prev, kondisiUnit: e.target.value } : prev))
                          }
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-sky-100 mb-1">Latitude GPS</label>
                        <DecimalInput
                          value={editingUnit.gpsLat}
                          onChange={(val) =>
                            setEditingUnit((prev) => (prev ? { ...prev, gpsLat: val } : prev))
                          }
                          placeholder="-7.5666"
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-sky-100 mb-1">Longitude GPS</label>
                        <DecimalInput
                          value={editingUnit.gpsLng}
                          onChange={(val) =>
                            setEditingUnit((prev) => (prev ? { ...prev, gpsLng: val } : prev))
                          }
                          placeholder="110.8167"
                          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-400/15 space-y-2">
                    <h4 className="text-xs font-bold text-sky-300">4 Slot Foto Dokumentasi Tambahan</h4>
                    <PhotoUploader
                      labels={['Tampak Depan', 'Bagian Dalam', 'Label / Nomor Seri', 'Kondisi Fisik / Mesin']}
                      values={editingUnit.fotoSlots || ['', '', '', '']}
                      onChange={(next) =>
                        setEditingUnit((prev) => (prev ? { ...prev, fotoSlots: next } : prev))
                      }
                      entityType="freezer_unit"
                      entityId={editingUnit.id}
                    />
                  </div>
                </>
              )}

              {/* Daftar Harga Sewa per Unit */}
              <div className="pt-4 border-t border-slate-400/15 space-y-3">
                <h4 className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-sky-300" />
                  Pengaturan Daftar Harga Sewa Unit
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <NominalInput
                    min={1}
                    value={tierDays}
                    onChange={setTierDays}
                    placeholder="Durasi (hari)"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-500 text-xs font-mono"
                  />
                  <select
                    value={tierProgram}
                    onChange={(e) => setTierProgram(e.target.value as RentalProgram)}
                    className="min-h-[42px] px-2.5 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-xs"
                  >
                    <option value="Sewa Reguler">Sewa Reguler</option>
                    <option value="Sewa Hak Milik">Sewa Hak Milik</option>
                  </select>
                  <NominalInput
                    value={tierPrice}
                    onChange={setTierPrice}
                    placeholder="Harga (Rp)"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white placeholder:text-slate-500 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={addPriceTier}
                    className="min-h-[42px] rounded-xl bg-sky-600 text-white text-xs font-semibold hover:bg-sky-500 cursor-pointer"
                  >
                    + Tambah Tarif
                  </button>
                </div>

                {(editingUnit.priceList || []).length > 0 && (
                  <div className="divide-y divide-slate-400/12 rounded-xl border border-slate-400/16 bg-[#0B1220]">
                    {editingUnit.priceList.map((tier) => (
                      <div key={tier.id} className="px-3 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-white">{tier.programSewa}</span>
                          <span className="text-slate-500"> · </span>
                          <span className="font-mono text-slate-300">{tier.durasiHari} hari</span>
                          <span className="text-slate-500"> · </span>
                          <strong className="font-mono text-sky-300">{formatRupiah(tier.harga)}</strong>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingUnit((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    priceList: prev.priceList.filter((p) => p.id !== tier.id),
                                  }
                                : prev
                            )
                          }
                          className="text-rose-400 hover:underline px-2 py-1 cursor-pointer"
                        >
                          Hapus
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-sky-100 mb-1">Catatan Tambahan</label>
                <textarea
                  rows={2}
                  value={editingUnit.catatan}
                  onChange={(e) =>
                    setEditingUnit((prev) => (prev ? { ...prev, catatan: e.target.value } : prev))
                  }
                  className="w-full p-3 rounded-xl border border-slate-400/20 bg-[#0B1220] text-white text-sm"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-400/15 bg-[#0B1220] flex items-center justify-between gap-2 shrink-0">
              {!isNew ? (
                <button
                  type="button"
                  onClick={() => handleDelete(editingUnit)}
                  className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-rose-400 hover:bg-rose-500/15 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Hapus
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUnit(null)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-400/20 bg-[#131F35] text-sm font-semibold text-slate-200 hover:bg-[#1B2B47] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 border border-sky-300/35 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-[0_0_16px_rgba(56,189,248,0.3)] disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Menyimpan...' : 'Simpan Unit'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deletingTarget)}
        title="Hapus Unit Freezer?"
        itemLabel={
          deletingTarget
            ? `${deletingTarget.kodeUnit} — ${deletingTarget.namaUnit || deletingTarget.merek}`
            : ''
        }
        description="Unit ini akan dihapus permanen dari daftar inventaris lokal dan cloud Firestore."
        warningNote={
          deletingTarget &&
          (deletingTarget.statusUnit === 'Disewa' ||
            deletingTarget.statusUnit === 'Sedang disewa' ||
            deletingTarget.statusUnit === 'Dipesan')
            ? `Perhatian: Status unit saat ini adalah "${deletingTarget.statusUnit}". Pastikan transaksi terkait sudah disesuaikan.`
            : undefined
        }
        loading={deleting}
        onCancel={() => setDeletingTarget(null)}
        onConfirm={confirmDeleteUnit}
      />
    </div>
  );
};
