import React, { useMemo, useRef, useState } from 'react';
import { Check, Crosshair, ExternalLink, MapPin, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildGoogleMapsUrl, toUpperText, todayIsoDate } from '../utils/format';
import { PhotoUploader } from '../components/PhotoUploader';
import { UnitMap, type MapUnitPoint } from '../components/UnitMap';
import { GoogleMapPicker } from '../components/GoogleMapPicker';
import { parseSignedDecimalInput } from '../utils/numericInput';
import { buildActiveRentalMapPoints } from '../utils/unitBookingStatus';

interface PendingLocationPrefill {
  sourceLabel: string;
  namaUsaha: string;
  alamatLokasi: string;
  gpsLat: string;
  gpsLng: string;
  gpsAccuracy: number | null;
  fotoLokasi: string[];
}

export const LocationsView: React.FC = () => {
  const { data, upsertRecord, notify } = useApp();
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [namaUsaha, setNamaUsaha] = useState('');
  const [alamatLokasi, setAlamatLokasi] = useState('');
  const [gpsLat, setGpsLat] = useState<string>('');
  const [gpsLng, setGpsLng] = useState<string>('');
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [fotoLokasi, setFotoLokasi] = useState<string[]>(['', '']);
  const [saving, setSaving] = useState(false);
  const [pendingPrefill, setPendingPrefill] = useState<PendingLocationPrefill | null>(null);
  const manualEditedRef = useRef(false);

  const hasExistingInputs = Boolean(
    namaUsaha.trim() || alamatLokasi.trim() || gpsLat.trim() || gpsLng.trim()
  );

  const applyPrefill = (prefill: PendingLocationPrefill) => {
    setNamaUsaha(prefill.namaUsaha);
    setAlamatLokasi(prefill.alamatLokasi);
    setGpsLat(prefill.gpsLat);
    setGpsLng(prefill.gpsLng);
    setGpsAccuracy(prefill.gpsAccuracy);
    if (prefill.fotoLokasi.some(Boolean)) {
      setFotoLokasi(prefill.fotoLokasi);
    }
    manualEditedRef.current = false;
    setPendingPrefill(null);
  };

  const handleSelectUnit = (unitId: string) => {
    setSelectedUnitId(unitId);
    const unit = data.freezer_units.find((u) => u.id === unitId);
    if (!unit) return;

    let nextNamaUsaha = '';
    let nextAlamat = unit.lokasiUnit || '';
    const item = data.transaction_unit_items.find((i) => i.unitId === unitId);
    if (item) {
      const tx = data.transactions.find((t) => t.id === item.transactionId);
      if (tx) {
        setSelectedCustomerId(tx.customerId);
        const cust = data.customers.find((c) => c.id === tx.customerId);
        if (cust) {
          nextNamaUsaha = cust.namaUsaha || '';
          if (!unit.lokasiUnit) nextAlamat = cust.lokasiPenggunaanDefault || tx.lokasiPenggunaan || '';
        }
      }
    }

    const candidate: PendingLocationPrefill = {
      sourceLabel: `Unit ${unit.kodeUnit}`,
      namaUsaha: nextNamaUsaha,
      alamatLokasi: nextAlamat,
      gpsLat: typeof unit.gpsLat === 'number' ? String(unit.gpsLat) : '',
      gpsLng: typeof unit.gpsLng === 'number' ? String(unit.gpsLng) : '',
      gpsAccuracy: unit.gpsAccuracy ?? null,
      fotoLokasi: [unit.fotoLokasi?.[0] || '', unit.fotoLokasi?.[1] || ''],
    };

    if (manualEditedRef.current && hasExistingInputs) {
      setPendingPrefill(candidate);
    } else {
      applyPrefill(candidate);
    }
  };

  const handleSelectCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    const cust = data.customers.find((c) => c.id === custId);
    if (!cust) return;
    const effLat = cust.lokasiPenggunaanLat ?? cust.gpsLat;
    const effLng = cust.lokasiPenggunaanLng ?? cust.gpsLng;
    const candidate: PendingLocationPrefill = {
      sourceLabel: `Pelanggan ${cust.nama}`,
      namaUsaha: cust.namaUsaha || '',
      alamatLokasi: cust.lokasiPenggunaanDefault || '',
      gpsLat: typeof effLat === 'number' ? String(effLat) : '',
      gpsLng: typeof effLng === 'number' ? String(effLng) : '',
      gpsAccuracy: cust.gpsAccuracy ?? null,
      fotoLokasi: [cust.fotoLokasiFreezer || '', cust.fotoLokasiDepan || ''],
    };

    if (manualEditedRef.current && hasExistingInputs) {
      setPendingPrefill(candidate);
    } else {
      applyPrefill(candidate);
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      notify('Perangkat/browser ini tidak mendukung GPS Geolocation.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLat(pos.coords.latitude.toFixed(6));
        setGpsLng(pos.coords.longitude.toFixed(6));
        setGpsAccuracy(Math.round(pos.coords.accuracy));
        notify(`Koordinat GPS direkam (akurasi ±${Math.round(pos.coords.accuracy)} meter).`, 'success');
      },
      (err) => notify(`Gagal mengambil GPS: ${err.message}`, 'error'),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnitId && !selectedCustomerId) {
      notify('Pilih minimal satu Unit Freezer atau Pelanggan untuk menyimpan lokasi.', 'error');
      return;
    }
    const latParsed = gpsLat !== '' ? Number(gpsLat) : null;
    const lngParsed = gpsLng !== '' ? Number(gpsLng) : null;
    const latNum = latParsed !== null && Number.isFinite(latParsed) ? latParsed : null;
    const lngNum = lngParsed !== null && Number.isFinite(lngParsed) ? lngParsed : null;
    const mapsUrl = buildGoogleMapsUrl(latNum, lngNum);

    setSaving(true);
    try {
      if (selectedUnitId) {
        const unit = data.freezer_units.find((u) => u.id === selectedUnitId);
        if (unit) {
          await upsertRecord('freezer_units', {
            ...unit,
            lokasiUnit: toUpperText(alamatLokasi) || unit.lokasiUnit,
            gpsLat: latNum,
            gpsLng: lngNum,
            gpsAccuracy,
            fotoLokasi: fotoLokasi.slice(0, 2),
          });
        }
      }
      if (selectedCustomerId) {
        const cust = data.customers.find((c) => c.id === selectedCustomerId);
        if (cust) {
          await upsertRecord('customers', {
            ...cust,
            namaUsaha: toUpperText(namaUsaha) || cust.namaUsaha,
            lokasiPenggunaanDefault: toUpperText(alamatLokasi) || cust.lokasiPenggunaanDefault,
            lokasiPenggunaanLat: latNum,
            lokasiPenggunaanLng: lngNum,
            lokasiPenggunaanMapsUrl: mapsUrl || cust.lokasiPenggunaanMapsUrl || '',
            gpsLat: cust.gpsLat ?? latNum,
            gpsLng: cust.gpsLng ?? lngNum,
            gpsAccuracy,
            googleMapsUrl: mapsUrl || cust.googleMapsUrl,
            fotoLokasiFreezer: fotoLokasi[0] || cust.fotoLokasiFreezer,
            fotoLokasiDepan: fotoLokasi[1] || cust.fotoLokasiDepan,
          });
        }
      }
      notify('Lokasi penggunaan & dokumentasi GPS berhasil disimpan.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan lokasi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const allPoints = useMemo<MapUnitPoint[]>(() => {
    const activePoints = buildActiveRentalMapPoints({
      transactions: data.transactions,
      items: data.transaction_unit_items,
      units: data.freezer_units,
      customers: data.customers,
      returns: data.freezer_returns,
      referenceDate: todayIsoDate(),
    });
    return activePoints.map((pt) => ({
      id: pt.id,
      kodeUnit: pt.kodeUnit,
      namaUnit: pt.namaUnit,
      customerNama: pt.customerNama,
      lokasi: pt.lokasi,
      lat: pt.lat,
      lng: pt.lng,
      status: pt.status,
    }));
  }, [
    data.transactions,
    data.transaction_unit_items,
    data.freezer_units,
    data.customers,
    data.freezer_returns,
  ]);

  const gmapsLink = buildGoogleMapsUrl(
    gpsLat !== '' ? Number(gpsLat) : null,
    gpsLng !== '' ? Number(gpsLng) : null
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold text-white flex items-center gap-2 tracking-tight">
          <MapPin className="w-5 h-5 text-cyan-300" />
          Lokasi Penggunaan Freezer
        </h2>
        <p className="text-xs text-slate-400">
          Catat koordinat GPS pemasangan, alamat usaha terpisah dari KTP, dan 2 slot dokumentasi lokasi.
        </p>
      </div>

      <form
        onSubmit={handleSaveLocation}
        className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.35)] p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Pilih Unit Freezer</label>
            <select
              value={selectedUnitId}
              onChange={(e) => handleSelectUnit(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
            >
              <option value="">-- Pilih Unit Freezer --</option>
              {data.freezer_units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.kodeUnit} — {u.namaUnit} ({u.statusUnit})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Pilih Pelanggan</label>
            <select
              value={selectedCustomerId}
              onChange={(e) => handleSelectCustomer(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white text-sm focus:outline-none focus:border-sky-400"
            >
              <option value="">-- Pilih Pelanggan --</option>
              {data.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.kodePelanggan} — {c.nama}
                </option>
              ))}
            </select>
          </div>
        </div>

        {pendingPrefill && (
          <div className="rounded-xl border border-amber-400/35 bg-amber-500/15 p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold text-amber-200">
                Data lokasi tersimpan ditemukan untuk {pendingPrefill.sourceLabel}
              </p>
              <p className="text-[11px] text-amber-100/90 truncate mt-0.5">
                {pendingPrefill.namaUsaha ? `${pendingPrefill.namaUsaha} · ` : ''}
                {pendingPrefill.alamatLokasi || 'Koordinat GPS tersedia'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => applyPrefill(pendingPrefill)}
                className="min-h-[36px] px-3 rounded-lg bg-sky-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-sky-500"
              >
                <Check className="w-3.5 h-3.5" />
                Terapkan Data
              </button>
              <button
                type="button"
                onClick={() => setPendingPrefill(null)}
                className="min-h-[36px] px-3 rounded-lg border border-amber-400/35 bg-white/[0.06] text-amber-200 text-[11px] font-semibold hover:bg-white/10"
              >
                Pertahankan Input Manual
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">
              Nama Usaha / Outlet Pemasangan
            </label>
            <input
              value={namaUsaha}
              onChange={(e) => {
                manualEditedRef.current = true;
                setNamaUsaha(e.target.value);
              }}
              placeholder="Mis. Kedai Es Krim Manahan"
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-sky-400"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={handleCaptureGps}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-sky-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-sky-500"
            >
              <Crosshair className="w-4 h-4" />
              Ambil GPS Perangkat
            </button>
            {gmapsLink && (
              <a
                href={gmapsLink}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 text-cyan-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-cyan-500/25 whitespace-nowrap"
              >
                OpenStreetMap
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-sky-100 mb-1">
            Alamat Lokasi Penggunaan / Pemasangan (Terpisah dari Alamat KTP)
          </label>
          <textarea
            rows={2}
            value={alamatLokasi}
            onChange={(e) => {
              manualEditedRef.current = true;
              setAlamatLokasi(e.target.value);
            }}
            placeholder="Jl. Slamet Riyadi No. ..., Surakarta"
            className="w-full p-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-sky-400"
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Latitude</label>
            <input
              type="text"
              inputMode="decimal"
              value={gpsLat}
              onChange={(e) => {
                manualEditedRef.current = true;
                setGpsLat(parseSignedDecimalInput(e.target.value).display);
              }}
              placeholder="-7.566600"
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Longitude</label>
            <input
              type="text"
              inputMode="decimal"
              value={gpsLng}
              onChange={(e) => {
                manualEditedRef.current = true;
                setGpsLng(parseSignedDecimalInput(e.target.value).display);
              }}
              placeholder="110.816700"
              className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-500 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-sky-100 mb-1">Akurasi (m)</label>
            <input
              readOnly
              value={gpsAccuracy !== null ? `±${gpsAccuracy} m` : '-'}
              className="w-full min-h-[44px] px-3 rounded-xl border border-white/10 bg-[#0B1220] text-xs font-mono text-slate-300"
            />
          </div>
        </div>

        <div className="rounded-xl border border-sky-400/20 bg-[#0B1220]/90 p-3.5 space-y-2.5">
          <div>
            <p className="text-xs font-bold text-cyan-300">
              Peta Interaktif Lokasi Penggunaan Freezer (Geser Marker)
            </p>
            <p className="text-[11px] text-slate-400">
              Cari alamat di kolom peta, klik titik lokasi, atau tahan &amp; geser pin marker untuk menyelaraskan koordinat.
            </p>
          </div>
          <GoogleMapPicker
            lat={gpsLat !== '' && Number.isFinite(Number(gpsLat)) ? Number(gpsLat) : null}
            lng={gpsLng !== '' && Number.isFinite(Number(gpsLng)) ? Number(gpsLng) : null}
            showSearch
            reverseGeocodeOnMove
            addressText={alamatLokasi}
            searchPlaceholder="Cari alamat outlet / lokasi pemasangan freezer..."
            onAddressInputChange={(val) => {
              manualEditedRef.current = true;
              setAlamatLokasi(val);
            }}
            heightClass="h-[240px] sm:h-[280px]"
            markerLabel="Lokasi Penggunaan Freezer (geser marker untuk menyesuaikan)"
            helperText="Tahan & geser marker di peta (atau aktifkan mode Satelit) lalu klik Simpan Lokasi & GPS."
            onSelectLocation={({ lat, lng, formattedAddress, source }) => {
              setGpsLat(lat.toFixed(6));
              setGpsLng(lng.toFixed(6));
              if (formattedAddress && (source === 'search' || !alamatLokasi.trim())) {
                setAlamatLokasi(formattedAddress);
              }
            }}
          />
        </div>

        <div className="pt-2">
          <h4 className="text-xs font-bold text-cyan-300 mb-2">
            Dokumentasi Lokasi (2 Slot Foto)
          </h4>
          <PhotoUploader
            labels={['Freezer di Lokasi', 'Tampak Depan Lokasi']}
            values={fotoLokasi}
            onChange={setFotoLokasi}
            entityType="location"
            entityId={selectedUnitId || selectedCustomerId || 'loc'}
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-sm font-semibold inline-flex items-center gap-2 hover:from-sky-400 hover:to-cyan-400 shadow-[0_0_16px_rgba(56,189,248,0.3)] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan...' : 'Simpan Lokasi & GPS'}
          </button>
        </div>
      </form>

      {/* Map of all saved unit locations */}
      <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.35)] p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold text-white">
          Sebaran Titik GPS Unit Terdaftar ({allPoints.length})
        </h3>
        <UnitMap points={allPoints} height={280} />
      </div>
    </div>
  );
};
