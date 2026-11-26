import React, { useEffect, useMemo, useState } from 'react';
import {
  Crosshair,
  Edit3,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
  Save,
  DollarSign,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  INVESTMENT_STATUSES,
  UNIT_KINDS,
  UNIT_STATUSES,
  type FreezerUnit,
  type MaintenanceLog,
  type RentalProgram,
  type UnitPriceTier,
  type UnitStatus,
} from '../types';
import { buildGoogleMapsUrl, formatRupiah, generateId, todayIsoDate } from '../utils/format';
import { PhotoUploader } from '../components/PhotoUploader';

const EMPTY_UNIT = (userId: string): FreezerUnit => ({
  id: generateId('unit'),
  userId,
  kodeUnit: '',
  namaUnit: '',
  jenisUnit: 'Chest Freezer',
  merek: '',
  model: '',
  nomorSeri: '',
  kapasitasLiter: 200,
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
  Tersedia: 'text-[#10B981]',
  Disewa: 'text-[#0284C7]',
  'Sedang disewa': 'text-[#0284C7]',
  Dipesan: 'text-[#0284C7]',
  'Dalam pengiriman': 'text-[#0284C7]',
  Maintenance: 'text-[#F59E0B]',
  Perawatan: 'text-[#F59E0B]',
  'Dalam Perbaikan': 'text-[#F59E0B]',
  Rusak: 'text-[#EF4444]',
  Hilang: 'text-[#EF4444]',
  Dikembalikan: 'text-slate-600',
  'Tidak Aktif': 'text-slate-500',
};

export const UnitsView: React.FC = () => {
  const {
    user,
    data,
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
  const [editingUnit, setEditingUnit] = useState<FreezerUnit | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);

  // Price tier quick add state
  const [tierDays, setTierDays] = useState(30);
  const [tierProgram, setTierProgram] = useState<RentalProgram>('Sewa Reguler');
  const [tierPrice, setTierPrice] = useState(250000);
  const [tierLabel, setTierLabel] = useState('');

  // Maintenance quick add state
  const [maintDate, setMaintDate] = useState(todayIsoDate());
  const [maintType, setMaintType] = useState('');
  const [maintTech, setMaintTech] = useState('');
  const [maintCost, setMaintCost] = useState(0);
  const [maintNote, setMaintNote] = useState('');

  // Handle navigation intents from Dashboard or Drafts
  useEffect(() => {
    if (!navIntent || navIntent.tab !== 'units') return;
    if (navIntent.action?.startsWith('filter:')) {
      setStatusFilter(navIntent.action.replace('filter:', ''));
    } else if (navIntent.action === 'resume-draft' && navIntent.draft) {
      const payload = navIntent.draft.payload as unknown as FreezerUnit;
      setEditingUnit({
        ...EMPTY_UNIT(user?.uid || ''),
        ...payload,
      });
      setIsNew(!data.freezer_units.some((u) => u.id === payload.id));
      setActiveDraftId(navIntent.draft.id);
    } else if (navIntent.entityId) {
      const found = data.freezer_units.find((u) => u.id === navIntent.entityId);
      if (found) {
        setEditingUnit({ ...found, fotoSlots: [...(found.fotoSlots || []), '', '', '', ''].slice(0, 4) });
        setIsNew(false);
      }
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent, data.freezer_units, user?.uid]);

  // Auto-save form draft to IndexedDB when editingUnit changes
  useEffect(() => {
    if (!editingUnit) return;
    const timer = setTimeout(() => {
      const draftId = activeDraftId || `draft_unit_${editingUnit.id}`;
      setActiveDraftId(draftId);
      saveFormDraft(
        'unit',
        editingUnit.namaUnit || editingUnit.kodeUnit || 'Draft Unit Baru',
        `${editingUnit.kodeUnit || 'Tanpa kode'} · ${editingUnit.statusUnit}`,
        editingUnit as unknown as Record<string, unknown>,
        draftId
      );
    }, 900);
    return () => clearTimeout(timer);
  }, [editingUnit, activeDraftId, saveFormDraft]);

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
    setEditingUnit(EMPTY_UNIT(user?.uid || ''));
    setIsNew(true);
    setActiveDraftId(null);
  };

  const openEdit = (u: FreezerUnit) => {
    setEditingUnit({
      ...u,
      fotoSlots: [u.fotoSlots?.[0] || '', u.fotoSlots?.[1] || '', u.fotoSlots?.[2] || '', u.fotoSlots?.[3] || ''],
      priceList: u.priceList || [],
      maintenanceLogs: u.maintenanceLogs || [],
    });
    setIsNew(false);
    setActiveDraftId(null);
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
      await upsertRecord('freezer_units', {
        ...editingUnit,
        kodeUnit: kodeClean,
        namaUnit: namaClean,
        fotoSlots: (editingUnit.fotoSlots || []).filter(Boolean).slice(0, 4),
      });
      if (activeDraftId) {
        await removeFormDraft(activeDraftId);
      }
      setEditingUnit(null);
      setActiveDraftId(null);
      notify(isNew ? 'Unit freezer berhasil ditambahkan.' : 'Data unit freezer diperbarui.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan unit.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (u: FreezerUnit) => {
    if (!window.confirm(`Hapus unit ${u.kodeUnit} (${u.namaUnit})?`)) return;
    await deleteRecord('freezer_units', u.id);
    notify('Unit freezer dihapus.', 'info');
  };

  const addPriceTier = () => {
    if (!editingUnit || tierPrice <= 0) return;
    const tier: UnitPriceTier = {
      id: generateId('prc'),
      durasiHari: Number(tierDays) || 30,
      programSewa: tierProgram,
      harga: Number(tierPrice),
      label: tierLabel.trim() || `${tierDays} Hari (${tierProgram})`,
    };
    setEditingUnit({ ...editingUnit, priceList: [...(editingUnit.priceList || []), tier] });
    setTierLabel('');
  };

  const addMaintLog = () => {
    if (!editingUnit || !maintType.trim()) return;
    const entry: MaintenanceLog = {
      id: generateId('mnt'),
      tanggal: maintDate,
      jenisServis: maintType.trim(),
      teknisi: maintTech.trim() || 'Teknisi Internal',
      biaya: Number(maintCost) || 0,
      catatan: maintNote.trim(),
    };
    setEditingUnit({
      ...editingUnit,
      maintenanceLogs: [entry, ...(editingUnit.maintenanceLogs || [])],
    });
    setMaintType('');
    setMaintTech('');
    setMaintCost(0);
    setMaintNote('');
  };

  return (
    <div className="space-y-5">
      {/* Header & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#172B4D]">Data Unit Freezer</h2>
          <p className="text-xs text-slate-500">
            Total {data.freezer_units.length} unit · Auto-save draft aktif saat pengisian form
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#0369A1] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Unit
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
            placeholder="Cari kode unit, nama, merek, owner, atau lokasi..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:border-[#0284C7] focus:bg-white"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {['ALL', 'Tersedia', 'Disewa', 'Maintenance', 'Hilang', ...UNIT_STATUSES.filter((s) => !['Tersedia', 'Disewa', 'Maintenance', 'Hilang'].includes(s))].map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === st
                    ? 'bg-[#0A2540] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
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
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center">
          <p className="text-sm font-semibold text-[#172B4D]">Belum ada unit freezer pada filter ini</p>
          <p className="mt-1 text-xs text-slate-500">
            Tambahkan unit baru atau impor dari Excel/CSV melalui menu Pengaturan.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5"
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
                className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex gap-3">
                  <div className="w-20 h-20 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={u.namaUnit}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs font-mono font-bold text-slate-400">
                        {u.kapasitasLiter || 0}L
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-[#0A2540]">{u.kodeUnit}</span>
                      <span className="text-slate-300">·</span>
                      <span className={`font-semibold ${STATUS_COLOR[u.statusUnit] || 'text-slate-600'}`}>
                        {u.statusUnit}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#172B4D] truncate mt-0.5">{u.namaUnit}</h3>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {u.jenisUnit} · {u.merek || '-'} {u.model || ''} · {u.kapasitasLiter || 0} L
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      Lokasi: {u.lokasiUnit || '-'} · Owner: {u.owner || '-'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                  <div className="font-mono tabular-nums text-slate-600 truncate">
                    {defaultPrice
                      ? `${formatRupiah(defaultPrice.harga)} / ${defaultPrice.durasiHari}hr`
                      : `Beli ${formatRupiah(u.hargaPembelian)}`}
                    {' · '}
                    <span className="font-sans text-slate-500">{u.statusInvestasi}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {typeof u.gpsLat === 'number' && typeof u.gpsLng === 'number' && (
                      <a
                        href={buildGoogleMapsUrl(u.gpsLat, u.gpsLng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 text-[#0284C7] hover:bg-sky-50 flex items-center justify-center"
                        aria-label="Buka Google Maps"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(u)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-[#172B4D] font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(u)}
                      className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"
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
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-[#172B4D]">
                  {isNew ? 'Tambah Unit Freezer Baru' : `Edit Unit ${editingUnit.kodeUnit}`}
                </h3>
                <p className="text-xs text-slate-500">Draft tersimpan otomatis di perangkat</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUnit(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Identitas & Spesifikasi */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">
                    Kode Unit (Unik) *
                  </label>
                  <input
                    required
                    value={editingUnit.kodeUnit}
                    onChange={(e) => setEditingUnit({ ...editingUnit, kodeUnit: e.target.value })}
                    placeholder="Contoh: FRZ-SOC-001"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Nama Unit *</label>
                  <input
                    required
                    value={editingUnit.namaUnit}
                    onChange={(e) => setEditingUnit({ ...editingUnit, namaUnit: e.target.value })}
                    placeholder="Contoh: GEA AB-318R 300L"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Jenis Unit</label>
                  <select
                    value={editingUnit.jenisUnit}
                    onChange={(e) =>
                      setEditingUnit({ ...editingUnit, jenisUnit: e.target.value as FreezerUnit['jenisUnit'] })
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {UNIT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Status Unit</label>
                  <select
                    value={editingUnit.statusUnit}
                    onChange={(e) =>
                      setEditingUnit({ ...editingUnit, statusUnit: e.target.value as UnitStatus })
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {UNIT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Merek</label>
                  <input
                    value={editingUnit.merek}
                    onChange={(e) => setEditingUnit({ ...editingUnit, merek: e.target.value })}
                    placeholder="GEA / RSA / Aqua / Modena"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Model</label>
                  <input
                    value={editingUnit.model}
                    onChange={(e) => setEditingUnit({ ...editingUnit, model: e.target.value })}
                    placeholder="AB-318-R"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Nomor Seri</label>
                  <input
                    value={editingUnit.nomorSeri}
                    onChange={(e) => setEditingUnit({ ...editingUnit, nomorSeri: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Kapasitas (Liter)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingUnit.kapasitasLiter}
                    onChange={(e) =>
                      setEditingUnit({ ...editingUnit, kapasitasLiter: Number(e.target.value) || 0 })
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Owner / Investor</label>
                  <input
                    value={editingUnit.owner}
                    onChange={(e) => setEditingUnit({ ...editingUnit, owner: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Kategori Sheet</label>
                  <input
                    value={editingUnit.kategoriSheet}
                    onChange={(e) => setEditingUnit({ ...editingUnit, kategoriSheet: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {/* Investasi & Modal */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h4 className="text-xs font-bold text-[#0A2540]">Data Investasi &amp; Cicilan Modal</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Harga Pembelian (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingUnit.hargaPembelian}
                      onChange={(e) =>
                        setEditingUnit({ ...editingUnit, hargaPembelian: Number(e.target.value) || 0 })
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Status Investasi</label>
                    <select
                      value={editingUnit.statusInvestasi}
                      onChange={(e) =>
                        setEditingUnit({
                          ...editingUnit,
                          statusInvestasi: e.target.value as FreezerUnit['statusInvestasi'],
                        })
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {INVESTMENT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Cicilan / Bulan (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingUnit.cicilanPerBulan}
                      onChange={(e) =>
                        setEditingUnit({ ...editingUnit, cicilanPerBulan: Number(e.target.value) || 0 })
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Jumlah Cicilan Total (Bln)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingUnit.jumlahCicilanTotal}
                      onChange={(e) =>
                        setEditingUnit({ ...editingUnit, jumlahCicilanTotal: Number(e.target.value) || 0 })
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">
                      Total Pembayaran Cicilan Terbayar (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingUnit.totalPembayaranCicilan}
                      onChange={(e) =>
                        setEditingUnit({
                          ...editingUnit,
                          totalPembayaranCicilan: Number(e.target.value) || 0,
                        })
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Lokasi, Kondisi & GPS */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#0A2540]">Lokasi, Kondisi &amp; GPS Pemasangan</h4>
                  <button
                    type="button"
                    onClick={handleCaptureGps}
                    className="min-h-[40px] px-3 rounded-lg bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    Ambil GPS
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Lokasi Unit</label>
                    <input
                      value={editingUnit.lokasiUnit}
                      onChange={(e) => setEditingUnit({ ...editingUnit, lokasiUnit: e.target.value })}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Kondisi Unit</label>
                    <input
                      value={editingUnit.kondisiUnit}
                      onChange={(e) => setEditingUnit({ ...editingUnit, kondisiUnit: e.target.value })}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Latitude GPS</label>
                    <input
                      type="number"
                      step="any"
                      value={editingUnit.gpsLat ?? ''}
                      onChange={(e) =>
                        setEditingUnit({
                          ...editingUnit,
                          gpsLat: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="-7.5666"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Longitude GPS</label>
                    <input
                      type="number"
                      step="any"
                      value={editingUnit.gpsLng ?? ''}
                      onChange={(e) =>
                        setEditingUnit({
                          ...editingUnit,
                          gpsLng: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="110.8167"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* 4 Slot Foto Unit */}
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <h4 className="text-xs font-bold text-[#0A2540]">4 Slot Foto Dokumentasi Unit</h4>
                <PhotoUploader
                  labels={['Tampak Depan', 'Bagian Dalam', 'Label / Nomor Seri', 'Kondisi Fisik / Mesin']}
                  values={editingUnit.fotoSlots || ['', '', '', '']}
                  onChange={(next) => setEditingUnit({ ...editingUnit, fotoSlots: next })}
                  entityType="freezer_unit"
                  entityId={editingUnit.id}
                />
              </div>

              {/* Daftar Harga Sewa per Unit */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-[#0284C7]" />
                  Pengaturan Daftar Harga Sewa Unit
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={tierDays}
                    onChange={(e) => setTierDays(Number(e.target.value) || 30)}
                    placeholder="Durasi (hari)"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                  <select
                    value={tierProgram}
                    onChange={(e) => setTierProgram(e.target.value as RentalProgram)}
                    className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="Sewa Reguler">Sewa Reguler</option>
                    <option value="Sewa Hak Milik">Sewa Hak Milik</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={tierPrice}
                    onChange={(e) => setTierPrice(Number(e.target.value) || 0)}
                    placeholder="Harga (Rp)"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={addPriceTier}
                    className="min-h-[42px] rounded-xl bg-[#0A2540] text-white text-xs font-semibold hover:bg-[#0284C7]"
                  >
                    + Tambah Tarif
                  </button>
                </div>

                {(editingUnit.priceList || []).length > 0 && (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {editingUnit.priceList.map((tier) => (
                      <div key={tier.id} className="px-3 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-[#172B4D]">{tier.programSewa}</span>
                          <span className="text-slate-400"> · </span>
                          <span className="font-mono">{tier.durasiHari} hari</span>
                          <span className="text-slate-400"> · </span>
                          <strong className="font-mono text-[#0284C7]">{formatRupiah(tier.harga)}</strong>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingUnit({
                              ...editingUnit,
                              priceList: editingUnit.priceList.filter((p) => p.id !== tier.id),
                            })
                          }
                          className="text-red-500 hover:underline px-2 py-1"
                        >
                          Hapus
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Riwayat Maintenance / Servis */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
                  <Wrench className="w-4 h-4 text-[#F59E0B]" />
                  Riwayat Maintenance &amp; Servis Unit
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={maintDate}
                    onChange={(e) => setMaintDate(e.target.value)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
                  />
                  <input
                    value={maintType}
                    onChange={(e) => setMaintType(e.target.value)}
                    placeholder="Jenis servis (mis. Isi Freon / Ganti Thermostat)"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
                  />
                  <input
                    value={maintTech}
                    onChange={(e) => setMaintTech(e.target.value)}
                    placeholder="Nama Teknisi"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    value={maintCost}
                    onChange={(e) => setMaintCost(Number(e.target.value) || 0)}
                    placeholder="Biaya Servis (Rp)"
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                  <input
                    value={maintNote}
                    onChange={(e) => setMaintNote(e.target.value)}
                    placeholder="Catatan perbaikan..."
                    className="sm:col-span-2 min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={addMaintLog}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
                >
                  + Catat Riwayat Servis
                </button>

                {(editingUnit.maintenanceLogs || []).length > 0 && (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {editingUnit.maintenanceLogs.map((m) => (
                      <div key={m.id} className="p-3 text-xs flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#172B4D]">
                            {m.jenisServis} · <span className="font-mono text-[#0284C7]">{formatRupiah(m.biaya)}</span>
                          </p>
                          <p className="text-slate-500">
                            {m.tanggal} · Teknisi: {m.teknisi} {m.catatan ? `· ${m.catatan}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingUnit({
                              ...editingUnit,
                              maintenanceLogs: editingUnit.maintenanceLogs.filter((x) => x.id !== m.id),
                            })
                          }
                          className="text-red-500 text-xs"
                        >
                          Hapus
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#172B4D] mb-1">Catatan Tambahan</label>
                <textarea
                  rows={2}
                  value={editingUnit.catatan}
                  onChange={(e) => setEditingUnit({ ...editingUnit, catatan: e.target.value })}
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingUnit(null)}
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
                {saving ? 'Menyimpan...' : 'Simpan Unit'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
