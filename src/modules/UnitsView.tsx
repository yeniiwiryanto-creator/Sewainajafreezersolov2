import React, { useEffect, useMemo, useState } from 'react';
import {
  Crosshair,
  Edit3,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  X,
  Save,
  DollarSign,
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
import { buildGoogleMapsUrl, formatRupiah, generateId, generateUnitCode, toUpperText } from '../utils/format';
import { PhotoUploader } from '../components/PhotoUploader';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { DecimalInput, NominalInput } from '../components/NumericInput';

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

  // Price tier quick add state
  const [tierDays, setTierDays] = useState(0);
  const [tierProgram, setTierProgram] = useState<RentalProgram>('Sewa Reguler');
  const [tierPrice, setTierPrice] = useState(0);
  const [tierLabel, setTierLabel] = useState('');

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
        setEditingUnit({ ...found, fotoSlots: [...(found.fotoSlots || []), '', '', '', ''].slice(0, 4) });
        setBrandMode(resolveBrandMode(found.merek));
        setIsNew(false);
      }
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent, data.freezer_units]);

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.freezer_units.filter((u) => {
      if (statusFilter === 'Disewa') {
        if (!['Disewa', 'Sedang disewa', 'Dipesan', 'Dalam pengiriman'].includes(u.statusUnit)) return false;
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
  }, [data.freezer_units, search, statusFilter]);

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
      priceList: u.priceList || [],
      maintenanceLogs: u.maintenanceLogs || [],
    });
    setBrandMode(resolveBrandMode(u.merek));
    setTierDays(0);
    setTierPrice(0);
    setTierLabel('');
    setIsNew(false);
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
        ...(existingUnit?.clientCreatedAt
          ? { clientCreatedAt: existingUnit.clientCreatedAt }
          : editingUnit.clientCreatedAt
            ? { clientCreatedAt: editingUnit.clientCreatedAt }
            : {}),
      };
      await upsertRecord('freezer_units', payload);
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
      if (editingUnit?.id === deletingTarget.id) {
        setEditingUnit(null);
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
          <h2 className="text-lg font-bold text-white tracking-tight">Data Unit Freezer</h2>
          <p className="text-xs text-slate-400">
            Total {data.freezer_units.length} unit inventaris freezer terdaftar
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:from-sky-400 hover:to-cyan-400 shadow-[0_0_18px_rgba(56,189,248,0.3)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Tambah Unit
        </button>
      </div>

      {/* Filter & Search */}
      <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.35)] p-3.5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode unit, nama, merek, owner, atau lokasi..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400 focus:bg-[#0D1B38]"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {['ALL', 'Tersedia', 'Disewa', 'Maintenance', 'Hilang', ...UNIT_STATUSES.filter((s) => !['Tersedia', 'Disewa', 'Maintenance', 'Hilang'].includes(s))].map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  statusFilter === st
                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-[0_0_14px_rgba(56,189,248,0.3)]'
                    : 'bg-white/[0.06] border border-white/10 text-slate-300 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                {st === 'ALL' ? 'Semua Status' : st}
              </button>
            )
          )}
        </div>
      </div>

      {/* Units List */}
      {filteredUnits.length === 0 ? (
        <div className="rounded-2xl bg-[#111B2E]/80 border border-dashed border-sky-400/30 p-8 text-center">
          <p className="text-sm font-semibold text-white">Belum ada unit freezer pada filter ini</p>
          <p className="mt-1 text-xs text-slate-400">
            Tambahkan unit baru atau impor dari Excel/CSV melalui menu Pengaturan.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 min-h-[44px] px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Tambah Unit Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredUnits.map((u) => {
            const thumb = u.fotoSlots?.find(Boolean);
            const defaultPrice = u.priceList?.[0];
            return (
              <div
                key={u.id}
                className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_24px_rgba(0,0,0,0.3)] p-4 flex flex-col justify-between gap-3 hover:border-cyan-400/40 transition-colors"
              >
                <div className="flex gap-3">
                  <div className="w-20 h-20 rounded-xl bg-[#0B1220] border border-sky-400/20 overflow-hidden shrink-0 flex items-center justify-center">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={u.namaUnit}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs font-mono font-bold text-cyan-300/80">
                        {u.kapasitasLiter || 0}L
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-cyan-300">{u.kodeUnit}</span>
                      <span className="text-slate-600">·</span>
                      <span className={`font-semibold ${STATUS_COLOR[u.statusUnit] || 'text-slate-300'}`}>
                        {u.statusUnit}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-white truncate mt-0.5">{u.namaUnit}</h3>
                    <p className="text-xs text-slate-300 truncate mt-0.5">
                      {u.jenisUnit} · {u.merek || '-'} {u.model || ''} · {u.kapasitasLiter || 0} L
                    </p>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      Lokasi: {u.lokasiUnit || '-'} · Owner: {u.owner || '-'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
                  <div className="font-mono tabular-nums text-sky-200 truncate">
                    {defaultPrice
                      ? `${formatRupiah(defaultPrice.harga)} / ${defaultPrice.durasiHari}hr`
                      : 'Tarif sewa belum diatur'}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {typeof u.gpsLat === 'number' && typeof u.gpsLng === 'number' && (
                      <a
                        href={buildGoogleMapsUrl(u.gpsLat, u.gpsLng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] min-w-[40px] rounded-lg border border-sky-400/30 bg-sky-500/15 text-cyan-300 hover:bg-sky-500/25 flex items-center justify-center"
                        aria-label="Buka Google Maps"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(u)}
                      className="min-h-[40px] px-3 rounded-lg border border-sky-400/25 bg-white/[0.06] text-sky-100 font-semibold inline-flex items-center gap-1.5 hover:bg-white/[0.12] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(u)}
                      className="min-h-[40px] min-w-[40px] rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-300 hover:text-rose-200 hover:bg-rose-500/25 flex items-center justify-center cursor-pointer"
                      aria-label="Hapus unit"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Unit Form Modal */}
      {editingUnit && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl bg-[#111B2E] text-[#F8FAFC] border border-sky-400/25 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_65px_rgba(0,0,0,0.7)]"
          >
            <div className="px-5 py-4 border-b border-white/10 bg-[#0B1220] flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-white">
                  {isNew ? 'Tambah Unit Freezer Baru' : `Edit Unit ${editingUnit.kodeUnit}`}
                </h3>
                <p className="text-xs text-slate-400">
                  {isNew
                    ? 'Kode unit unik terisi otomatis dari sistem. Lengkapi spesifikasi & tarif sewa.'
                    : 'Perbarui spesifikasi, daftar harga sewa, dan informasi unit.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUnit(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Identitas & Spesifikasi */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-sky-100">
                      Kode Unit (Unik Otomatis) *
                    </label>
                    {isNew && (
                      <span className="text-[10px] font-semibold text-cyan-300">Auto-Sistem</span>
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
                        ? 'border-sky-400/20 bg-[#0B1220] text-cyan-300'
                        : 'border-sky-400/25 bg-[#0B1220] text-white'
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-sky-400"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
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
                      className="mt-2 w-full min-h-[42px] px-3 rounded-xl border border-cyan-400/50 text-sm bg-sky-500/15 text-white placeholder:text-slate-400"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm font-mono"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm font-mono"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm"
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
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm"
                  />
                </div>
              </div>

              {/* Lokasi, Kondisi & GPS + Foto (hanya tampil saat edit unit lama, dihapus saat tambah unit baru) */}
              {!isNew && (
                <>
                  <div className="pt-4 border-t border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-cyan-300">Lokasi, Kondisi &amp; GPS Pemasangan</h4>
                      <button
                        type="button"
                        onClick={handleCaptureGps}
                        className="min-h-[40px] px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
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
                          className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm"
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
                          className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm"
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
                          className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm font-mono"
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
                          className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm font-mono"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-white/10 space-y-2">
                    <h4 className="text-xs font-bold text-cyan-300">4 Slot Foto Dokumentasi Unit</h4>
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
              <div className="pt-4 border-t border-white/10 space-y-3">
                <h4 className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-cyan-300" />
                  Pengaturan Daftar Harga Sewa Unit
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <NominalInput
                    min={1}
                    value={tierDays}
                    onChange={setTierDays}
                    placeholder="Durasi (hari)"
                    className="min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-xs font-mono"
                  />
                  <select
                    value={tierProgram}
                    onChange={(e) => setTierProgram(e.target.value as RentalProgram)}
                    className="min-h-[42px] px-2.5 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-xs"
                  >
                    <option value="Sewa Reguler">Sewa Reguler</option>
                    <option value="Sewa Hak Milik">Sewa Hak Milik</option>
                  </select>
                  <NominalInput
                    value={tierPrice}
                    onChange={setTierPrice}
                    placeholder="Harga (Rp)"
                    className="min-h-[42px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-xs font-mono"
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
                  <div className="divide-y divide-white/10 rounded-xl border border-sky-400/20 bg-[#0B1220]">
                    {editingUnit.priceList.map((tier) => (
                      <div key={tier.id} className="px-3 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-white">{tier.programSewa}</span>
                          <span className="text-slate-500"> · </span>
                          <span className="font-mono text-slate-300">{tier.durasiHari} hari</span>
                          <span className="text-slate-500"> · </span>
                          <strong className="font-mono text-cyan-300">{formatRupiah(tier.harga)}</strong>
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
                          className="text-rose-400 hover:underline px-2 py-1"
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
                  className="w-full p-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-white/10 bg-[#0B1220] flex items-center justify-between gap-2 shrink-0">
              {!isNew ? (
                <button
                  type="button"
                  onClick={() => handleDelete(editingUnit)}
                  className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-rose-400 hover:bg-rose-500/15 inline-flex items-center gap-1.5"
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
                  className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/[0.06] text-sm font-semibold text-slate-200 hover:bg-white/10"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-sm font-semibold inline-flex items-center gap-2 hover:from-sky-400 hover:to-cyan-400 shadow-[0_0_16px_rgba(56,189,248,0.3)] disabled:opacity-60"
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
