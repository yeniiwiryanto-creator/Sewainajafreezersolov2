import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Contact,
  Copy,
  Crosshair,
  Edit3,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Plus,
  Receipt,
  Save,
  ScanLine,
  Search,
  Trash2,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Customer, KtpOcrField, KtpOcrResult } from '../types';
import {
  buildGoogleMapsUrl,
  buildWhatsAppLink,
  formatDateId,
  formatRupiah,
  generateCustomerCode,
  generateId,
  normalizeIndonesianPhone,
  validateNik16,
  validateTanggalLahirDmy,
} from '../utils/format';
import { compressImageFile } from '../utils/imageCompress';
import { generateContractPdfPreview } from '../utils/pdfGenerator';
import { PhotoUploader } from '../components/PhotoUploader';
import { PdfPreviewModal, type PdfPreviewDoc } from '../components/PdfPreviewModal';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { prepareTransparentPdfSignatures } from '../utils/signatureBgRemove';
import {
  GoogleLocationsOverviewMap,
  GoogleMapPicker,
  geocodeAddressViaProxy,
  type OverviewMapPoint,
} from '../components/GoogleMapPicker';

const EMPTY_CUSTOMER = (userId: string, existingCodes: string[]): Customer => ({
  id: generateId('cust'),
  userId,
  kodePelanggan: generateCustomerCode(existingCodes),
  nik: '',
  nama: '',
  noHp: '',
  noWa: '',
  tempatLahir: '',
  tanggalLahir: '',
  jenisKelamin: '',
  alamatKtp: '',
  rtRw: '',
  kelurahanDesa: '',
  kecamatan: '',
  kabupatenKota: '',
  provinsi: 'Jawa Tengah',
  agama: '',
  statusPerkawinan: '',
  pekerjaan: '',
  kewarganegaraan: 'WNI',
  berlakuHingga: 'SEUMUR HIDUP',
  lokasiPenggunaanDefault: '',
  lokasiPenggunaanLat: null,
  lokasiPenggunaanLng: null,
  lokasiPenggunaanMapsUrl: '',
  namaUsaha: '',
  gpsLat: null,
  gpsLng: null,
  gpsAccuracy: null,
  googleMapsUrl: '',
  fotoKtpDepan: '',
  fotoKtpBelakang: '',
  fotoPelanggan: '',
  fotoLokasiFreezer: '',
  fotoLokasiDepan: '',
  catatan: '',
});

type OcrConfidenceMap = Partial<Record<keyof Omit<KtpOcrResult, 'isValidKtp'>, KtpOcrField>>;

const KTP_FIELD_TO_CUSTOMER: Array<{
  ocrKey: keyof Omit<KtpOcrResult, 'isValidKtp'>;
  custKey: keyof Customer;
  label: string;
}> = [
  { ocrKey: 'nik', custKey: 'nik', label: 'NIK (16 Digit)' },
  { ocrKey: 'nama', custKey: 'nama', label: 'Nama Lengkap' },
  { ocrKey: 'tempatLahir', custKey: 'tempatLahir', label: 'Tempat Lahir' },
  { ocrKey: 'tanggalLahir', custKey: 'tanggalLahir', label: 'Tanggal Lahir' },
  { ocrKey: 'jenisKelamin', custKey: 'jenisKelamin', label: 'Jenis Kelamin' },
  { ocrKey: 'alamat', custKey: 'alamatKtp', label: 'Alamat KTP' },
  { ocrKey: 'rtRw', custKey: 'rtRw', label: 'RT/RW' },
  { ocrKey: 'kelurahanDesa', custKey: 'kelurahanDesa', label: 'Kelurahan/Desa' },
  { ocrKey: 'kecamatan', custKey: 'kecamatan', label: 'Kecamatan' },
  { ocrKey: 'kabupatenKota', custKey: 'kabupatenKota', label: 'Kabupaten/Kota' },
  { ocrKey: 'provinsi', custKey: 'provinsi', label: 'Provinsi' },
  { ocrKey: 'agama', custKey: 'agama', label: 'Agama' },
  { ocrKey: 'statusPerkawinan', custKey: 'statusPerkawinan', label: 'Status Perkawinan' },
  { ocrKey: 'pekerjaan', custKey: 'pekerjaan', label: 'Pekerjaan' },
  { ocrKey: 'kewarganegaraan', custKey: 'kewarganegaraan', label: 'Kewarganegaraan' },
  { ocrKey: 'berlakuHingga', custKey: 'berlakuHingga', label: 'Berlaku Hingga' },
];

export const CustomersView: React.FC = () => {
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

  const [search, setSearch] = useState('');
  const [showOverviewMap, setShowOverviewMap] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<Customer | null>(null);
  const [detailPinDraft, setDetailPinDraft] = useState<{
    lat: number;
    lng: number;
    googleMapsUrl: string;
  } | null>(null);
  const [savingDetailPin, setSavingDetailPin] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<PdfPreviewDoc | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);

  // OCR KTP state
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrElapsedSec, setOcrElapsedSec] = useState(0);
  const [ocrLastDurationSec, setOcrLastDurationSec] = useState<number | null>(null);
  const [ocrConfidence, setOcrConfidence] = useState<OcrConfidenceMap>({});
  const [heldFields, setHeldFields] = useState<Array<{ label: string; custKey: keyof Customer; value: string; confidence: number }>>([]);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const ocrAbortReasonRef = useRef<'user' | 'timeout' | null>(null);

  // Auto-geocode KTP address state
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoStatus, setGeoStatus] = useState('');
  const [pinMode, setPinMode] = useState<'auto' | 'manual' | 'gps' | null>(null);
  const manualPinAddrRef = useRef<string | null>(null);
  const initialEditAddrRef = useRef<string | null>(null);

  // Default freezer usage location geocode & visual map state
  const [usageGeoLoading, setUsageGeoLoading] = useState(false);
  const [usageGeoStatus, setUsageGeoStatus] = useState('');
  const [usagePinMode, setUsagePinMode] = useState<'auto' | 'manual' | 'gps' | 'ktp' | null>(null);

  useEffect(() => {
    setDetailPinDraft(null);
  }, [selectedDetail?.id]);

  const ktpAddressQuery = useMemo(() => {
    if (!editing) return '';
    return [
      editing.alamatKtp,
      editing.kelurahanDesa,
      editing.kecamatan,
      editing.kabupatenKota,
      editing.provinsi,
    ]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(', ');
  }, [
    editing?.alamatKtp,
    editing?.kelurahanDesa,
    editing?.kecamatan,
    editing?.kabupatenKota,
    editing?.provinsi,
  ]);

  const hasEnoughKtpAddress = Boolean(
    editing &&
      (editing.alamatKtp.trim().length >= 4 ||
        editing.kelurahanDesa.trim().length >= 3 ||
        editing.kecamatan.trim().length >= 3)
  );

  useEffect(() => {
    if (!editing || !hasEnoughKtpAddress) return;
    if (manualPinAddrRef.current === ktpAddressQuery) return;
    if (
      initialEditAddrRef.current === ktpAddressQuery &&
      typeof editing.gpsLat === 'number' &&
      typeof editing.gpsLng === 'number'
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        setGeoLoading(true);
        setGeoStatus('Mencari koordinat otomatis dari alamat KTP...');
        const res = await geocodeAddressViaProxy(ktpAddressQuery, controller.signal);
        if (controller.signal.aborted) return;
        if (res.found && res.result) {
          const lat = Number(res.result.lat.toFixed(6));
          const lng = Number(res.result.lng.toFixed(6));
          setEditing((prev) =>
            prev
              ? {
                  ...prev,
                  gpsLat: lat,
                  gpsLng: lng,
                  googleMapsUrl: buildGoogleMapsUrl(lat, lng),
                }
              : prev
          );
          setGeoStatus('Koordinat otomatis terisi dari alamat KTP. Geser pin jika perlu penyesuaian.');
          setPinMode('auto');
        } else {
          setGeoStatus(res.error || 'Alamat KTP belum ditemukan di peta. Silakan geser pin manual.');
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setGeoStatus('Gagal mencari koordinat otomatis. Anda dapat memilih titik manual di peta.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setGeoLoading(false);
        }
      }
    }, 800);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [ktpAddressQuery, hasEnoughKtpAddress, editing?.id]);

  const handleManualGeocodeKtp = async () => {
    if (!editing || !ktpAddressQuery || ktpAddressQuery.length < 4) {
      notify('Lengkapi alamat KTP terlebih dahulu.', 'warning');
      return;
    }
    manualPinAddrRef.current = null;
    setGeoLoading(true);
    setGeoStatus('Menyelaraskan titik peta dari alamat KTP...');
    try {
      const res = await geocodeAddressViaProxy(ktpAddressQuery);
      if (res.found && res.result) {
        const lat = Number(res.result.lat.toFixed(6));
        const lng = Number(res.result.lng.toFixed(6));
        setEditing((prev) =>
          prev
            ? {
                ...prev,
                gpsLat: lat,
                gpsLng: lng,
                googleMapsUrl: buildGoogleMapsUrl(lat, lng),
              }
            : prev
        );
        setGeoStatus('Koordinat berhasil diperbarui dari alamat KTP.');
        notify('Koordinat peta diperbarui sesuai alamat KTP.', 'success');
      } else {
        setGeoStatus(res.error || 'Alamat tidak ditemukan. Silakan klik peta secara manual.');
        notify(res.error || 'Alamat KTP tidak ditemukan di OpenStreetMap.', 'warning');
      }
    } catch {
      setGeoStatus('Gagal menyelaraskan koordinat.');
    } finally {
      setGeoLoading(false);
    }
  };

  const handleGeocodeUsageLocation = async () => {
    if (!editing) return;
    const query = (editing.lokasiPenggunaanDefault || '').trim();
    if (query.length < 4) {
      notify('Isi alamat lokasi penggunaan freezer terlebih dahulu (min. 4 karakter).', 'warning');
      return;
    }
    setUsageGeoLoading(true);
    setUsageGeoStatus('Mencari koordinat lokasi penggunaan freezer...');
    try {
      const res = await geocodeAddressViaProxy(query);
      if (res.found && res.result) {
        const lat = Number(res.result.lat.toFixed(6));
        const lng = Number(res.result.lng.toFixed(6));
        const mapsUrl = buildGoogleMapsUrl(lat, lng);
        setEditing((prev) =>
          prev
            ? {
                ...prev,
                lokasiPenggunaanLat: lat,
                lokasiPenggunaanLng: lng,
                lokasiPenggunaanMapsUrl: mapsUrl,
                googleMapsUrl: prev.googleMapsUrl || mapsUrl,
              }
            : prev
        );
        setUsagePinMode('auto');
        setUsageGeoStatus('Titik koordinat ditemukan dari alamat lokasi penggunaan. Geser marker untuk presisi.');
        notify('Titik peta lokasi penggunaan freezer berhasil ditemukan.', 'success');
      } else {
        setUsageGeoStatus(res.error || 'Alamat lokasi tidak ditemukan. Silakan cari lewat kolom peta atau klik peta manual.');
        notify(res.error || 'Alamat lokasi penggunaan tidak ditemukan di OpenStreetMap.', 'warning');
      }
    } catch {
      setUsageGeoStatus('Gagal mencari koordinat lokasi penggunaan.');
    } finally {
      setUsageGeoLoading(false);
    }
  };

  const handleCaptureUsageGps = () => {
    if (!editing) return;
    if (!navigator.geolocation) {
      notify('Geolocation tidak tersedia di browser ini.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const mapsUrl = buildGoogleMapsUrl(lat, lng);
        setEditing((prev) =>
          prev
            ? {
                ...prev,
                lokasiPenggunaanLat: lat,
                lokasiPenggunaanLng: lng,
                lokasiPenggunaanMapsUrl: mapsUrl,
                gpsAccuracy: Math.round(pos.coords.accuracy),
                googleMapsUrl: prev.googleMapsUrl || mapsUrl,
              }
            : prev
        );
        setUsagePinMode('gps');
        setUsageGeoStatus(`Koordinat GPS perangkat direkam (±${Math.round(pos.coords.accuracy)}m).`);
        notify(`GPS lokasi penggunaan direkam (±${Math.round(pos.coords.accuracy)}m).`, 'success');
      },
      (err) => notify(`Gagal mengambil GPS: ${err.message}`, 'error'),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const handleCopyFromKtpLocation = () => {
    if (!editing) return;
    const fullKtpAddr = ktpAddressQuery || editing.alamatKtp.trim();
    const hasKtpCoords =
      typeof editing.gpsLat === 'number' &&
      typeof editing.gpsLng === 'number' &&
      Number.isFinite(editing.gpsLat) &&
      Number.isFinite(editing.gpsLng);
    if (!fullKtpAddr && !hasKtpCoords) {
      notify('Alamat atau titik koordinat KTP belum diisi.', 'warning');
      return;
    }
    const mapsUrl = hasKtpCoords
      ? buildGoogleMapsUrl(editing.gpsLat, editing.gpsLng)
      : editing.googleMapsUrl || '';
    setEditing((prev) =>
      prev
        ? {
            ...prev,
            lokasiPenggunaanDefault: fullKtpAddr || prev.lokasiPenggunaanDefault,
            lokasiPenggunaanLat: hasKtpCoords ? prev.gpsLat : prev.lokasiPenggunaanLat,
            lokasiPenggunaanLng: hasKtpCoords ? prev.gpsLng : prev.lokasiPenggunaanLng,
            lokasiPenggunaanMapsUrl: mapsUrl || prev.lokasiPenggunaanMapsUrl,
          }
        : prev
    );
    setUsagePinMode('ktp');
    setUsageGeoStatus('Alamat & titik koordinat disalin dari data KTP. Anda tetap dapat menggeser pin di peta.');
    notify('Lokasi penggunaan default disamakan dengan alamat & titik KTP.', 'success');
  };

  useEffect(() => {
    if (!ocrLoading) return;
    setOcrElapsedSec(0);
    const interval = window.setInterval(() => {
      setOcrElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [ocrLoading]);

  useEffect(() => {
    return () => {
      ocrAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!navIntent || navIntent.tab !== 'customers') return;
    if (navIntent.entityId) {
      const found = data.customers.find((c) => c.id === navIntent.entityId);
      if (found) setSelectedDetail(found);
    }
    clearNavIntent();
  }, [navIntent, clearNavIntent, data.customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.customers;
    return data.customers.filter(
      (c) =>
        c.nama.toLowerCase().includes(q) ||
        (c.nik || '').toLowerCase().includes(q) ||
        (c.kodePelanggan || '').toLowerCase().includes(q) ||
        (c.noWa || '').toLowerCase().includes(q) ||
        (c.lokasiPenggunaanDefault || '').toLowerCase().includes(q)
    );
  }, [data.customers, search]);

  const mappedCustomerPoints = useMemo<OverviewMapPoint[]>(() => {
    return filtered
      .map((c) => {
        const lat = c.lokasiPenggunaanLat ?? c.gpsLat;
        const lng = c.lokasiPenggunaanLng ?? c.gpsLng;
        return { c, lat, lng };
      })
      .filter(
        ({ lat, lng }) =>
          typeof lat === 'number' &&
          typeof lng === 'number' &&
          Number.isFinite(lat) &&
          Number.isFinite(lng)
      )
      .map(({ c, lat, lng }) => ({
        id: c.id,
        title: c.nama,
        subtitle: `${c.kodePelanggan}${c.namaUsaha ? ` · ${c.namaUsaha}` : ''}`,
        address: c.lokasiPenggunaanDefault || c.alamatKtp || '-',
        lat: lat as number,
        lng: lng as number,
      }));
  }, [filtered]);

  const handleSaveDetailPin = async () => {
    if (!selectedDetail || !detailPinDraft) return;
    setSavingDetailPin(true);
    try {
      const updated = await upsertRecord('customers', {
        ...selectedDetail,
        lokasiPenggunaanLat: detailPinDraft.lat,
        lokasiPenggunaanLng: detailPinDraft.lng,
        lokasiPenggunaanMapsUrl: detailPinDraft.googleMapsUrl,
        gpsLat: selectedDetail.gpsLat ?? detailPinDraft.lat,
        gpsLng: selectedDetail.gpsLng ?? detailPinDraft.lng,
        googleMapsUrl: detailPinDraft.googleMapsUrl,
      });
      setSelectedDetail(updated);
      setDetailPinDraft(null);
      notify('Koordinat lokasi penggunaan freezer default berhasil diperbarui.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui koordinat pelanggan.', 'error');
    } finally {
      setSavingDetailPin(false);
    }
  };

  const handleOverviewCustomerDrag = async (
    custId: string,
    lat: number,
    lng: number,
    googleMapsUrl: string
  ) => {
    const target = data.customers.find((c) => c.id === custId);
    if (!target) return;
    try {
      const updated = await upsertRecord('customers', {
        ...target,
        lokasiPenggunaanLat: lat,
        lokasiPenggunaanLng: lng,
        lokasiPenggunaanMapsUrl: googleMapsUrl,
        gpsLat: target.gpsLat ?? lat,
        gpsLng: target.gpsLng ?? lng,
        googleMapsUrl,
      });
      if (selectedDetail?.id === updated.id) setSelectedDetail(updated);
      notify(`Titik lokasi freezer ${target.nama} diperbarui (${lat.toFixed(5)}, ${lng.toFixed(5)}).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memperbarui titik GPS.', 'error');
    }
  };

  const resetOcrState = () => {
    ocrAbortReasonRef.current = 'user';
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrLoading(false);
    setOcrStatus('');
    setOcrError(null);
    setOcrLastDurationSec(null);
    setOcrConfidence({});
    setHeldFields([]);
  };

  const openCreate = () => {
    resetOcrState();
    manualPinAddrRef.current = null;
    initialEditAddrRef.current = null;
    setGeoStatus('');
    setPinMode(null);
    setUsageGeoStatus('');
    setUsagePinMode(null);
    setEditing(
      EMPTY_CUSTOMER(
        user?.uid || '',
        data.customers.map((c) => c.kodePelanggan)
      )
    );
    setIsNew(true);
  };

  const openEdit = (c: Customer) => {
    resetOcrState();
    manualPinAddrRef.current = null;
    initialEditAddrRef.current = [
      c.alamatKtp,
      c.kelurahanDesa,
      c.kecamatan,
      c.kabupatenKota,
      c.provinsi,
    ]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(', ');
    setGeoStatus('');
    setPinMode(null);
    setUsageGeoStatus('');
    setUsagePinMode(null);
    setEditing({
      ...c,
      lokasiPenggunaanLat: c.lokasiPenggunaanLat ?? null,
      lokasiPenggunaanLng: c.lokasiPenggunaanLng ?? null,
      lokasiPenggunaanMapsUrl:
        c.lokasiPenggunaanMapsUrl ||
        buildGoogleMapsUrl(c.lokasiPenggunaanLat ?? null, c.lokasiPenggunaanLng ?? null),
    });
    setIsNew(false);
  };

  const handleContactPicker = async () => {
    const navContacts = (navigator as unknown as {
      contacts?: { select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> };
    }).contacts;
    if (!navContacts || !editing) {
      notify('Contact Picker API hanya didukung pada browser mobile tertentu (Chrome Android).', 'info');
      return;
    }
    try {
      const picked = await navContacts.select(['name', 'tel'], { multiple: false });
      if (picked?.[0]) {
        const tel = normalizeIndonesianPhone(picked[0].tel?.[0] || '');
        setEditing({
          ...editing,
          nama: editing.nama || picked[0].name?.[0] || '',
          noHp: tel || editing.noHp,
          noWa: tel || editing.noWa,
        });
        notify('Kontak berhasil dipilih.', 'success');
      }
    } catch {
      notify('Pemilihan kontak dibatalkan.', 'info');
    }
  };

  const handleCancelOcr = () => {
    ocrAbortReasonRef.current = 'user';
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrLoading(false);
    setOcrStatus('');
    setOcrError('Pemindaian dibatalkan. Anda dapat mencoba foto ulang kapan saja.');
  };

  const handleOcrKtpFile = async (file?: File) => {
    if (!file || !editing) return;
    ocrAbortRef.current?.abort();
    const controller = new AbortController();
    ocrAbortRef.current = controller;
    ocrAbortReasonRef.current = null;

    const startedAt = Date.now();
    setOcrLoading(true);
    setOcrError(null);
    setOcrLastDurationSec(null);
    setOcrStatus('Mengompresi foto KTP...');
    setHeldFields([]);

    const timeoutId = window.setTimeout(() => {
      ocrAbortReasonRef.current = 'timeout';
      controller.abort();
    }, 35000);

    try {
      const compressed = await compressImageFile(file, {
        maxDimensionPx: 960,
        quality: 0.76,
      });

      if (controller.signal.aborted) return;

      // Attach KTP front photo automatically
      setEditing((prev) => (prev ? { ...prev, fotoKtpDepan: compressed.dataUrl } : prev));
      setOcrStatus('Memindai data e-KTP dengan Gemini Vision...');

      const res = await fetch('/api/ocr-ktp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: compressed.dataUrl,
          mimeType: compressed.mimeType,
        }),
        signal: controller.signal,
      });

      const rawBody = await res.text();
      let json: { success?: boolean; data?: KtpOcrResult; error?: string; elapsedMs?: number } = {};
      try {
        json = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        throw new Error(
          res.status === 404
            ? 'Layanan OCR (/api/ocr-ktp) belum aktif (HTTP 404). Pastikan kode terbaru sudah di-deploy ulang beserta folder api/.'
            : res.status === 504 || res.status === 502
              ? 'Server OCR sibuk atau waktu tunggu habis. Silakan coba lagi.'
              : `Respon server tidak valid (HTTP ${res.status}).`
        );
      }

      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Gagal memproses OCR KTP (HTTP ${res.status}).`);
      }

      const ocr = json.data;
      if (!ocr.isValidKtp) {
        setOcrError('Gambar terdeteksi bukan e-KTP Indonesia yang jelas. Pastikan seluruh kartu KTP terlihat terang & tidak buram.');
        notify('Gambar terdeteksi bukan e-KTP Indonesia yang jelas. Silakan ulangi foto.', 'warning');
      }

      const confMap: OcrConfidenceMap = {};
      const nextHeld: Array<{ label: string; custKey: keyof Customer; value: string; confidence: number }> = [];
      const updates: Partial<Customer> = { fotoKtpDepan: compressed.dataUrl };

      for (const mapping of KTP_FIELD_TO_CUSTOMER) {
        const field = ocr[mapping.ocrKey];
        if (!field) continue;
        confMap[mapping.ocrKey] = field;
        const val = String(field.value || '').trim();
        const conf = Number(field.confidence || 0);

        if (!val) continue;

        if (conf < 50) {
          // Hold back autofill if confidence < 50%
          nextHeld.push({ label: mapping.label, custKey: mapping.custKey, value: val, confidence: conf });
        } else {
          if (mapping.custKey === 'jenisKelamin') {
            const norm = val.toLowerCase().includes('perempuan')
              ? 'Perempuan'
              : val.toLowerCase().includes('laki')
                ? 'Laki-laki'
                : '';
            updates.jenisKelamin = norm;
          } else if (mapping.custKey === 'nik') {
            updates.nik = val.replace(/\D/g, '').slice(0, 16);
          } else {
            (updates as Record<string, unknown>)[mapping.custKey] = val;
          }
        }
      }

      setOcrConfidence(confMap);
      setHeldFields(nextHeld);
      setEditing((prev) => (prev ? { ...prev, ...updates } : prev));
      const elapsedSec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
      setOcrLastDurationSec(elapsedSec);

      const lowCount = Object.values(confMap).filter((f) => f && f.confidence >= 50 && f.confidence < 80).length;
      if (ocr.isValidKtp) {
        notify(
          `OCR KTP selesai (${elapsedSec} dtk)! ${lowCount > 0 ? `${lowCount} field ditandai kuning (<80%). ` : ''}${
            nextHeld.length > 0 ? `${nextHeld.length} field ditahan (<50%).` : ''
          }`,
          'success'
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (ocrAbortReasonRef.current === 'timeout') {
          const msg = 'Waktu pemindaian habis (35 dtk). Periksa koneksi internet dan ulangi foto KTP yang lebih jelas.';
          setOcrError(msg);
          notify(msg, 'error');
        }
      } else {
        const msg = err instanceof Error ? err.message : 'Gagal menjalankan OCR KTP.';
        setOcrError(msg);
        notify(msg, 'error');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
      }
      setOcrLoading(false);
      setOcrStatus('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.nama.trim()) {
      notify('Nama pelanggan wajib diisi.', 'error');
      return;
    }
    if (editing.nik) {
      const nikCheck = validateNik16(editing.nik);
      if (!nikCheck.valid) {
        notify(nikCheck.message, 'error');
        return;
      }
    }
    const dobCheck = validateTanggalLahirDmy(editing.tanggalLahir);
    if (!dobCheck.valid) {
      notify(dobCheck.message, 'error');
      return;
    }

    setSaving(true);
    try {
      const normHp = normalizeIndonesianPhone(editing.noHp);
      const normWa = normalizeIndonesianPhone(editing.noWa || editing.noHp);
      const usageLat = editing.lokasiPenggunaanLat ?? null;
      const usageLng = editing.lokasiPenggunaanLng ?? null;
      const resolvedUsageMapsUrl =
        (editing.lokasiPenggunaanMapsUrl || '').trim() ||
        buildGoogleMapsUrl(usageLat, usageLng);
      const resolvedPrimaryMapsUrl =
        resolvedUsageMapsUrl ||
        editing.googleMapsUrl ||
        buildGoogleMapsUrl(usageLat ?? editing.gpsLat, usageLng ?? editing.gpsLng);
      const saved = await upsertRecord('customers', {
        ...editing,
        nama: editing.nama.trim(),
        noHp: normHp,
        noWa: normWa,
        lokasiPenggunaanLat: usageLat,
        lokasiPenggunaanLng: usageLng,
        lokasiPenggunaanMapsUrl: resolvedUsageMapsUrl,
        googleMapsUrl: resolvedPrimaryMapsUrl,
      });
      setEditing(null);
      if (selectedDetail?.id === saved.id) setSelectedDetail(saved);
      notify(isNew ? 'Pelanggan baru berhasil disimpan.' : 'Data pelanggan diperbarui.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan pelanggan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const getFieldHighlight = (ocrKey: keyof Omit<KtpOcrResult, 'isValidKtp'>) => {
    const f = ocrConfidence[ocrKey];
    if (!f) return 'border-slate-300';
    if (f.confidence < 80 && f.confidence >= 50) return 'border-[#F59E0B] bg-amber-50/70';
    if (f.confidence >= 80) return 'border-[#10B981]/60 bg-emerald-50/30';
    return 'border-slate-300';
  };

  const getConfidenceNote = (ocrKey: keyof Omit<KtpOcrResult, 'isValidKtp'>) => {
    const f = ocrConfidence[ocrKey];
    if (!f) return null;
    if (f.confidence >= 80) {
      return <span className="text-[11px] text-[#10B981] font-mono">OCR {f.confidence}%</span>;
    }
    if (f.confidence >= 50) {
      return (
        <span className="text-[11px] text-[#B45309] font-medium">
          Periksa ulang (OCR {f.confidence}%)
        </span>
      );
    }
    return null;
  };

  const nikValidation = editing?.nik ? validateNik16(editing.nik) : null;
  const dobValidation = editing?.tanggalLahir ? validateTanggalLahirDmy(editing.tanggalLahir) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#172B4D]">Data Pelanggan</h2>
          <p className="text-xs text-slate-500">
            Total {data.customers.length} pelanggan · {mappedCustomerPoints.length} bertitik GPS · Scan OCR e-KTP
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowOverviewMap((v) => !v)}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              showOverviewMap
                ? 'bg-[#0A2540] border-[#0A2540] text-white'
                : 'bg-white border-slate-300 text-[#0A2540] hover:bg-slate-50'
            }`}
          >
            <MapPin className="w-4 h-4 text-[#0284C7]" />
            {showOverviewMap ? 'Tutup Peta' : `Peta Pelanggan (${mappedCustomerPoints.length})`}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#0369A1] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Pelanggan
          </button>
        </div>
      </div>

      {/* Interactive Overview Google Map for Customers */}
      {showOverviewMap && (
        <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0A2540] flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#0284C7]" />
                Peta Interaktif Lokasi Pelanggan (OpenStreetMap)
              </h3>
              <p className="text-[11px] text-slate-500">
                Klik marker untuk detail pelanggan, atau tahan &amp; geser marker langsung untuk koreksi koordinat.
              </p>
            </div>
          </div>
          <GoogleLocationsOverviewMap
            points={mappedCustomerPoints}
            heightClass="h-[270px] sm:h-[320px]"
            emptyText="Belum ada pelanggan dengan koordinat GPS. Buka form Tambah/Edit Pelanggan atau Detail Pelanggan untuk menandai lokasi di peta."
            onMarkerDragEnd={handleOverviewCustomerDrag}
            onSelectPoint={(id) => {
              const found = data.customers.find((c) => c.id === id);
              if (found) setSelectedDetail(found);
            }}
            actionLabel="Buka Detail"
          />
        </div>
      )}

      {/* Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, NIK 16 digit, kode pelanggan, WA, atau lokasi usaha..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm focus:outline-none focus:border-[#0284C7] focus:bg-white"
          />
        </div>
      </div>

      {/* Customer Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center">
          <p className="text-sm font-semibold text-[#172B4D]">Belum ada data pelanggan</p>
          <p className="mt-1 text-xs text-slate-500">
            Tambahkan pelanggan baru secara manual atau gunakan Scan e-KTP otomatis.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ScanLine className="w-4 h-4" />
            Tambah &amp; Scan e-KTP
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((c) => {
            const custTxs = data.transactions.filter((t) => t.customerId === c.id);
            const activeCount = custTxs.filter(
              (t) => t.statusPenyewaan === 'Dalam Penyewaan' || t.statusPenyewaan === 'Booking'
            ).length;
            return (
              <div
                key={c.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-14 h-14 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                    {c.fotoPelanggan ? (
                      <img
                        src={c.fotoPelanggan}
                        alt={c.nama}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <UserIcon className="w-6 h-6 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-mono text-slate-500">
                      {c.kodePelanggan} · {activeCount > 0 ? `${activeCount} sewa aktif` : `${custTxs.length} transaksi`}
                    </div>
                    <h3 className="text-sm font-bold text-[#172B4D] truncate">{c.nama}</h3>
                    <p className="text-xs font-mono text-slate-600 truncate">
                      NIK: {c.nik || '-'} · WA: {c.noWa || c.noHp || '-'}
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {c.namaUsaha ? `${c.namaUsaha} — ` : ''}
                      {c.lokasiPenggunaanDefault || c.alamatKtp || '-'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        navigateWithIntent({ tab: 'transactions', action: `new-for-customer:${c.id}` })
                      }
                      className="min-h-[38px] px-2.5 rounded-lg bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#0369A1]"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      Sewa Baru
                    </button>
                    {c.noWa && (
                      <a
                        href={buildWhatsAppLink(c.noWa, `Halo ${c.nama}, ini dari SEWAin Aja Freezer SOC.`)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-[#10B981] hover:bg-emerald-50 inline-flex items-center gap-1"
                      >
                        WA
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDetail(c)}
                      className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-[#172B4D] hover:bg-slate-50"
                    >
                      Timeline
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(c)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 flex items-center justify-center"
                      aria-label="Edit pelanggan"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingCustomer(c)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"
                      aria-label="Hapus pelanggan"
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

      {/* Customer Detail & Timeline Modal */}
      {selectedDetail && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedDetail(null)}
        >
          <div
            className="w-full max-w-xl bg-white rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-[#0284C7]">{selectedDetail.kodePelanggan}</p>
                <h3 className="text-base font-bold text-[#172B4D]">{selectedDetail.nama}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Quick Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = selectedDetail.id;
                    setSelectedDetail(null);
                    navigateWithIntent({ tab: 'transactions', action: `new-for-customer:${id}` });
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Receipt className="w-4 h-4" />
                  Buat Transaksi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const latestTx = data.transactions.find((t) => t.customerId === selectedDetail.id);
                    if (!latestTx) {
                      notify('Pelanggan ini belum memiliki transaksi untuk cetak kontrak.', 'warning');
                      return;
                    }
                    const items = data.transaction_unit_items.filter((i) => i.transactionId === latestTx.id);
                    const sig = data.transaction_signatures.find((s) => s.transactionId === latestTx.id);
                    const customerSnapshot = selectedDetail;
                    const paymentProofsSnapshot = data.payment_proofs;
                    setPdfPreviewDoc({
                      title: `Pratinjau Surat Perjanjian — ${latestTx.nomorInvoice}`,
                      fileName: `Perjanjian_Sewa_${latestTx.nomorInvoice.replace(/\//g, '-')}.pdf`,
                      generate: async () => {
                        const clean = await prepareTransparentPdfSignatures({
                          signature: sig,
                          settings,
                        });
                        return generateContractPdfPreview({
                          transaction: latestTx,
                          items,
                          customer: customerSnapshot,
                          signature: clean.signature,
                          paymentProofs: paymentProofsSnapshot,
                          settings: clean.settings,
                        });
                      },
                    });
                  }}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-[#172B4D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-50"
                >
                  <FileText className="w-4 h-4 text-[#0284C7]" />
                  Lihat / Cetak Kontrak
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const activeTx = data.transactions.find(
                      (t) =>
                        t.customerId === selectedDetail.id &&
                        t.statusPenyewaan !== 'Dibatalkan' &&
                        t.sisaTagihan > 0
                    );
                    if (!activeTx) {
                      notify('Tidak ada tagihan aktif untuk alokasi pembayaran parsial.', 'info');
                      return;
                    }
                    setSelectedDetail(null);
                    navigateWithIntent({
                      tab: 'transactions',
                      entityId: activeTx.id,
                      action: 'open-payment',
                    });
                  }}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-[#172B4D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-50"
                >
                  <Wallet className="w-4 h-4 text-[#10B981]" />
                  Alokasi Bayar
                </button>
              </div>

              {/* Biodata & Lokasi */}
              <div className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-1.5">
                <p><strong>NIK:</strong> <span className="font-mono">{selectedDetail.nik || '-'}</span></p>
                <p><strong>TTL:</strong> {selectedDetail.tempatLahir || '-'}, {selectedDetail.tanggalLahir || '-'} ({selectedDetail.jenisKelamin || '-'})</p>
                <p><strong>HP / WA:</strong> <span className="font-mono">{selectedDetail.noHp || '-'} / {selectedDetail.noWa || '-'}</span></p>
                <p><strong>Alamat KTP:</strong> {selectedDetail.alamatKtp || '-'} RT/RW {selectedDetail.rtRw || '-'}, {selectedDetail.kelurahanDesa}, {selectedDetail.kecamatan}, {selectedDetail.kabupatenKota}</p>
                <p>
                  <strong>Lokasi Penggunaan Freezer Default:</strong>{' '}
                  {selectedDetail.lokasiPenggunaanDefault || '-'}
                  {selectedDetail.namaUsaha ? ` (${selectedDetail.namaUsaha})` : ''}
                </p>
                {(() => {
                  const effLat = detailPinDraft
                    ? detailPinDraft.lat
                    : (selectedDetail.lokasiPenggunaanLat ?? selectedDetail.gpsLat);
                  const effLng = detailPinDraft
                    ? detailPinDraft.lng
                    : (selectedDetail.lokasiPenggunaanLng ?? selectedDetail.gpsLng);
                  const effUrl =
                    detailPinDraft?.googleMapsUrl ||
                    selectedDetail.lokasiPenggunaanMapsUrl ||
                    selectedDetail.googleMapsUrl ||
                    buildGoogleMapsUrl(effLat, effLng);
                  return (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                      {typeof effLat === 'number' && typeof effLng === 'number' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0284C7]">
                          <MapPin className="w-3 h-3" />
                          {effLat.toFixed(6)}, {effLng.toFixed(6)}
                        </span>
                      )}
                      {effUrl && (
                        <a
                          href={effUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#0284C7] font-semibold underline"
                        >
                          Buka Lokasi di OpenStreetMap <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Interactive Draggable Google Map for Default Freezer Usage Location */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#0284C7]" />
                      Peta Lokasi Penggunaan Freezer Default (Pin Dapat Digeser)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Geser marker, klik peta, atau ubah angka Latitude/Longitude untuk menyesuaikan titik pemasangan default.
                    </p>
                  </div>
                  {detailPinDraft && (
                    <button
                      type="button"
                      disabled={savingDetailPin}
                      onClick={handleSaveDetailPin}
                      className="min-h-[38px] px-3 rounded-lg bg-[#10B981] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-600 disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingDetailPin ? 'Menyimpan...' : 'Simpan Titik Lokasi'}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Latitude Lokasi Default
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={
                        detailPinDraft
                          ? detailPinDraft.lat
                          : (selectedDetail.lokasiPenggunaanLat ?? selectedDetail.gpsLat ?? '')
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = Number(raw);
                        if (raw === '' || !Number.isFinite(parsed)) return;
                        const currentLng =
                          detailPinDraft?.lng ??
                          selectedDetail.lokasiPenggunaanLng ??
                          selectedDetail.gpsLng ??
                          110.8167;
                        setDetailPinDraft({
                          lat: parsed,
                          lng: currentLng,
                          googleMapsUrl: buildGoogleMapsUrl(parsed, currentLng),
                        });
                      }}
                      placeholder="-7.566600"
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Longitude Lokasi Default
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={
                        detailPinDraft
                          ? detailPinDraft.lng
                          : (selectedDetail.lokasiPenggunaanLng ?? selectedDetail.gpsLng ?? '')
                      }
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = Number(raw);
                        if (raw === '' || !Number.isFinite(parsed)) return;
                        const currentLat =
                          detailPinDraft?.lat ??
                          selectedDetail.lokasiPenggunaanLat ??
                          selectedDetail.gpsLat ??
                          -7.5666;
                        setDetailPinDraft({
                          lat: currentLat,
                          lng: parsed,
                          googleMapsUrl: buildGoogleMapsUrl(currentLat, parsed),
                        });
                      }}
                      placeholder="110.816700"
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                </div>
                <GoogleMapPicker
                  lat={
                    detailPinDraft
                      ? detailPinDraft.lat
                      : (selectedDetail.lokasiPenggunaanLat ?? selectedDetail.gpsLat)
                  }
                  lng={
                    detailPinDraft
                      ? detailPinDraft.lng
                      : (selectedDetail.lokasiPenggunaanLng ?? selectedDetail.gpsLng)
                  }
                  showSearch
                  searchPlaceholder="Cari alamat / outlet lokasi penggunaan freezer..."
                  heightClass="h-[230px] sm:h-[260px]"
                  markerLabel={`Lokasi Freezer Default — ${selectedDetail.nama} (geser untuk menyesuaikan)`}
                  helperText="Tahan & geser marker di peta (atau aktifkan mode Satelit) lalu klik Simpan Titik Lokasi."
                  onSelectLocation={({ lat, lng, googleMapsUrl }) => {
                    setDetailPinDraft({ lat, lng, googleMapsUrl });
                  }}
                />
              </div>

              {/* Timeline Aktivitas Pelanggan */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-[#0A2540]">Timeline Aktivitas Pelanggan</h4>
                {(() => {
                  const txs = data.transactions.filter((t) => t.customerId === selectedDetail.id);
                  const pays = data.payment_proofs.filter((p) => p.customerId === selectedDetail.id);
                  const rets = data.freezer_returns.filter((r) => r.customerId === selectedDetail.id);
                  const events = [
                    ...txs.map((t) => ({
                      id: `tx_${t.id}`,
                      date: t.tanggalMulai || t.clientCreatedAt || '',
                      title: `Transaksi ${t.nomorInvoice}`,
                      desc: `${t.statusPenyewaan} · ${t.statusPembayaran} · Total ${formatRupiah(t.totalTagihan)}`,
                    })),
                    ...pays.map((p) => ({
                      id: `pay_${p.id}`,
                      date: p.tanggalBayar || p.clientCreatedAt || '',
                      title: `Pembayaran ${formatRupiah(p.nominal)}`,
                      desc: `Metode ${p.metode || '-'} ${p.catatan ? `· ${p.catatan}` : ''}`,
                    })),
                    ...rets.map((r) => ({
                      id: `ret_${r.id}`,
                      date: r.tanggalPengembalian || r.clientCreatedAt || '',
                      title: `Pengembalian ${r.nomorDokumen}`,
                      desc: `Unit ${r.kodeUnit} · Kondisi: ${r.kondisiKembali}`,
                    })),
                  ].sort((a, b) => b.date.localeCompare(a.date));

                  if (events.length === 0) {
                    return <p className="text-xs text-slate-500">Belum ada riwayat transaksi atau pembayaran.</p>;
                  }
                  return (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {events.map((ev) => (
                        <div key={ev.id} className="p-3 text-xs">
                          <p className="font-mono text-slate-400">{formatDateId(ev.date)}</p>
                          <p className="font-semibold text-[#172B4D] mt-0.5">{ev.title}</p>
                          <p className="text-slate-600">{ev.desc}</p>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDeletingCustomer(selectedDetail)}
                className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Hapus Pelanggan
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = selectedDetail;
                  setSelectedDetail(null);
                  openEdit(target);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0369A1]"
              >
                <Edit3 className="w-4 h-4" />
                Edit Biodata
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Create / Edit + OCR KTP Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-[#172B4D]">
                  {isNew ? 'Tambah Pelanggan Baru' : `Edit Pelanggan ${editing.kodePelanggan}`}
                </h3>
                <p className="text-xs text-slate-500">Scan e-KTP AI untuk autofill biodata otomatis</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetOcrState();
                  setEditing(null);
                }}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* OCR KTP Scanner Panel */}
              <div className="rounded-2xl bg-[#0A2540] text-white p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold flex items-center gap-2">
                      <ScanLine className="w-4 h-4 text-[#38BDF8]" />
                      Scan / OCR e-KTP Indonesia (Gemini Vision)
                    </h4>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Ekstraksi otomatis 16 field KTP + skor akurasi per field (kuning &lt;80%, ditahan &lt;50%).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label
                      className={`min-h-[44px] px-3.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold inline-flex items-center gap-1.5 ${
                        ocrLoading ? 'opacity-80 pointer-events-none' : 'cursor-pointer hover:bg-[#0369A1]'
                      }`}
                    >
                      {ocrLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4" />
                      )}
                      {ocrLoading ? `Memindai (${ocrElapsedSec} dtk)` : 'Kamera KTP'}
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={ocrLoading}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.currentTarget.value = '';
                          handleOcrKtpFile(f);
                        }}
                      />
                    </label>
                    {ocrLoading ? (
                      <button
                        type="button"
                        onClick={handleCancelOcr}
                        className="min-h-[44px] px-3.5 rounded-xl bg-red-500/25 border border-red-400/50 text-red-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-500/35"
                      >
                        <X className="w-4 h-4" />
                        Batalkan
                      </button>
                    ) : (
                      <label className="min-h-[44px] px-3.5 rounded-xl bg-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-white/25">
                        Upload Foto
                        <input
                          type="file"
                          accept="image/*"
                          disabled={ocrLoading}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.currentTarget.value = '';
                            handleOcrKtpFile(f);
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>

                {ocrLoading && (
                  <div className="rounded-xl bg-sky-500/15 border border-sky-400/30 px-3 py-2 text-xs text-sky-100 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38BDF8] shrink-0" />
                      {ocrStatus || 'Memindai e-KTP...'}
                    </span>
                    <span className="font-mono text-[#38BDF8] shrink-0">{ocrElapsedSec} dtk</span>
                  </div>
                )}

                {!ocrLoading && ocrLastDurationSec !== null && !ocrError && (
                  <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3 py-2 text-xs text-emerald-100 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                    <span>
                      Data KTP berhasil diekstrak dalam <strong className="font-mono">{ocrLastDurationSec} dtk</strong>. Silakan periksa field di bawah.
                    </span>
                  </div>
                )}

                {!ocrLoading && ocrError && (
                  <div className="rounded-xl bg-red-500/20 border border-red-400/40 px-3 py-2.5 text-xs text-red-100 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                    <span>{ocrError}</span>
                  </div>
                )}

                {heldFields.length > 0 && (
                  <div className="rounded-xl bg-amber-500/20 border border-amber-400/40 p-3 text-xs space-y-2">
                    <p className="font-semibold text-amber-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      Field dengan akurasi &lt;50% ditahan dari autofill:
                    </p>
                    <div className="space-y-1.5">
                      {heldFields.map((hf) => (
                        <div key={hf.label} className="flex items-center justify-between gap-2 bg-black/20 rounded-lg px-2.5 py-1.5">
                          <span className="truncate">
                            {hf.label}: <strong>{hf.value}</strong> ({hf.confidence}%)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditing((prev) =>
                                prev ? ({ ...prev, [hf.custKey]: hf.value } as Customer) : prev
                              );
                              setHeldFields((prev) => prev.filter((x) => x.custKey !== hf.custKey));
                            }}
                            className="px-2 py-1 rounded bg-amber-400 text-[#0A2540] font-semibold shrink-0"
                          >
                            Terapkan
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Identitas Utama */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">Kode Pelanggan</label>
                  <input
                    value={editing.kodePelanggan}
                    onChange={(e) => setEditing({ ...editing, kodePelanggan: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-slate-50 text-sm font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">NIK (16 Digit)</label>
                    {getConfidenceNote('nik')}
                  </div>
                  <input
                    value={editing.nik}
                    maxLength={16}
                    inputMode="numeric"
                    onChange={(e) =>
                      setEditing({ ...editing, nik: e.target.value.replace(/\D/g, '').slice(0, 16) })
                    }
                    placeholder="3372xxxxxxxxxxxx"
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono ${getFieldHighlight('nik')}`}
                  />
                  {nikValidation && (
                    <p
                      className={`mt-1 text-[11px] flex items-center gap-1 ${
                        nikValidation.valid ? 'text-[#10B981]' : 'text-[#EF4444]'
                      }`}
                    >
                      {nikValidation.valid ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {nikValidation.message}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Nama Lengkap sesuai KTP *</label>
                    {getConfidenceNote('nama')}
                  </div>
                  <input
                    required
                    value={editing.nama}
                    onChange={(e) => setEditing({ ...editing, nama: e.target.value })}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('nama')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">No. HP / Telepon</label>
                    <button
                      type="button"
                      onClick={handleContactPicker}
                      className="text-[11px] font-semibold text-[#0284C7] inline-flex items-center gap-1 hover:underline"
                    >
                      <Contact className="w-3.5 h-3.5" /> Pilih Kontak
                    </button>
                  </div>
                  <input
                    type="tel"
                    value={editing.noHp}
                    onChange={(e) => setEditing({ ...editing, noHp: e.target.value })}
                    onBlur={() =>
                      setEditing((prev) =>
                        prev
                          ? {
                              ...prev,
                              noHp: normalizeIndonesianPhone(prev.noHp),
                              noWa: prev.noWa || normalizeIndonesianPhone(prev.noHp),
                            }
                          : prev
                      )
                    }
                    placeholder="0812xxxxxxxx"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172B4D] mb-1">No. WhatsApp</label>
                  <input
                    type="tel"
                    value={editing.noWa}
                    onChange={(e) => setEditing({ ...editing, noWa: e.target.value })}
                    onBlur={() =>
                      setEditing((prev) =>
                        prev ? { ...prev, noWa: normalizeIndonesianPhone(prev.noWa) } : prev
                      )
                    }
                    placeholder="0812xxxxxxxx"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Tempat Lahir</label>
                    {getConfidenceNote('tempatLahir')}
                  </div>
                  <input
                    value={editing.tempatLahir}
                    onChange={(e) => setEditing({ ...editing, tempatLahir: e.target.value })}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('tempatLahir')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Tanggal Lahir (DD-MM-YYYY)</label>
                    {getConfidenceNote('tanggalLahir')}
                  </div>
                  <input
                    value={editing.tanggalLahir}
                    onChange={(e) => setEditing({ ...editing, tanggalLahir: e.target.value })}
                    placeholder="17-08-1990"
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono ${getFieldHighlight('tanggalLahir')}`}
                  />
                  {dobValidation && !dobValidation.valid && (
                    <p className="mt-1 text-[11px] text-[#EF4444]">{dobValidation.message}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Jenis Kelamin</label>
                    {getConfidenceNote('jenisKelamin')}
                  </div>
                  <select
                    value={editing.jenisKelamin}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        jenisKelamin: e.target.value as Customer['jenisKelamin'],
                      })
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm bg-white ${getFieldHighlight('jenisKelamin')}`}
                  >
                    <option value="">-- Pilih --</option>
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Agama</label>
                    {getConfidenceNote('agama')}
                  </div>
                  <input
                    value={editing.agama}
                    onChange={(e) => setEditing({ ...editing, agama: e.target.value })}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('agama')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Status Perkawinan</label>
                    {getConfidenceNote('statusPerkawinan')}
                  </div>
                  <input
                    value={editing.statusPerkawinan}
                    onChange={(e) => setEditing({ ...editing, statusPerkawinan: e.target.value })}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('statusPerkawinan')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Pekerjaan</label>
                    {getConfidenceNote('pekerjaan')}
                  </div>
                  <input
                    value={editing.pekerjaan}
                    onChange={(e) => setEditing({ ...editing, pekerjaan: e.target.value })}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('pekerjaan')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Kewarganegaraan</label>
                    {getConfidenceNote('kewarganegaraan')}
                  </div>
                  <input
                    value={editing.kewarganegaraan}
                    onChange={(e) => setEditing({ ...editing, kewarganegaraan: e.target.value })}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kewarganegaraan')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#172B4D]">Berlaku Hingga</label>
                    {getConfidenceNote('berlakuHingga')}
                  </div>
                  <input
                    value={editing.berlakuHingga}
                    onChange={(e) => setEditing({ ...editing, berlakuHingga: e.target.value })}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('berlakuHingga')}`}
                  />
                </div>
              </div>

              {/* Alamat KTP Lengkap */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h4 className="text-xs font-bold text-[#0A2540]">Alamat Lengkap sesuai KTP</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[#172B4D]">Alamat / Jalan / Dukuh</label>
                      {getConfidenceNote('alamat')}
                    </div>
                    <input
                      value={editing.alamatKtp}
                      onChange={(e) => setEditing({ ...editing, alamatKtp: e.target.value })}
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('alamat')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[#172B4D]">RT / RW</label>
                      {getConfidenceNote('rtRw')}
                    </div>
                    <input
                      value={editing.rtRw}
                      onChange={(e) => setEditing({ ...editing, rtRw: e.target.value })}
                      placeholder="001/002"
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono ${getFieldHighlight('rtRw')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[#172B4D]">Kelurahan / Desa</label>
                      {getConfidenceNote('kelurahanDesa')}
                    </div>
                    <input
                      value={editing.kelurahanDesa}
                      onChange={(e) => setEditing({ ...editing, kelurahanDesa: e.target.value })}
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kelurahanDesa')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[#172B4D]">Kecamatan</label>
                      {getConfidenceNote('kecamatan')}
                    </div>
                    <input
                      value={editing.kecamatan}
                      onChange={(e) => setEditing({ ...editing, kecamatan: e.target.value })}
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kecamatan')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-[#172B4D]">Kabupaten / Kota</label>
                      {getConfidenceNote('kabupatenKota')}
                    </div>
                    <input
                      value={editing.kabupatenKota}
                      onChange={(e) => setEditing({ ...editing, kabupatenKota: e.target.value })}
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kabupatenKota')}`}
                    />
                  </div>
                </div>

                {/* Koordinat Otomatis Alamat KTP & Visual Google Maps Picker */}
                <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#0A2540]">
                        Koordinat &amp; Peta Alamat KTP (OpenStreetMap)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {geoLoading
                          ? 'Mencari koordinat otomatis dari alamat KTP...'
                          : geoStatus || 'Latitude & Longitude terisi otomatis saat alamat KTP diisi.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleManualGeocodeKtp}
                      disabled={geoLoading}
                      className="min-h-[36px] px-3 rounded-lg border border-[#0284C7] bg-white text-[#0284C7] text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-sky-50 disabled:opacity-60"
                    >
                      {geoLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crosshair className="w-3.5 h-3.5" />
                      )}
                      Cari dari Alamat KTP
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Latitude (Otomatis / Manual)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={editing.gpsLat ?? ''}
                        onChange={(e) => {
                          const nextLat = e.target.value === '' ? null : Number(e.target.value);
                          manualPinAddrRef.current = ktpAddressQuery;
                          setEditing({
                            ...editing,
                            gpsLat: nextLat,
                            googleMapsUrl: buildGoogleMapsUrl(nextLat, editing.gpsLng),
                          });
                        }}
                        placeholder="-7.566600"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Longitude (Otomatis / Manual)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={editing.gpsLng ?? ''}
                        onChange={(e) => {
                          const nextLng = e.target.value === '' ? null : Number(e.target.value);
                          manualPinAddrRef.current = ktpAddressQuery;
                          setEditing({
                            ...editing,
                            gpsLng: nextLng,
                            googleMapsUrl: buildGoogleMapsUrl(editing.gpsLat, nextLng),
                          });
                        }}
                        placeholder="110.816700"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                      />
                    </div>
                  </div>

                  <GoogleMapPicker
                    lat={editing.gpsLat}
                    lng={editing.gpsLng}
                    heightClass="h-[230px] sm:h-[260px]"
                    markerLabel="Geser marker untuk menentukan titik GPS pelanggan secara akurat"
                    helperText={
                      pinMode === 'manual'
                        ? 'Titik disesuaikan manual lewat marker peta. Anda masih bisa menggeser pin untuk akurasi.'
                        : 'Jika titik otomatis kurang akurat, tahan & geser marker di peta (gunakan mode Satelit untuk presisi tinggi).'
                    }
                    onSelectLocation={({ lat, lng, googleMapsUrl, source }) => {
                      manualPinAddrRef.current = ktpAddressQuery;
                      setPinMode(source === 'gps' ? 'gps' : 'manual');
                      setGeoStatus(
                        source === 'marker-drag'
                          ? 'Titik GPS disesuaikan dengan menggeser marker.'
                          : source === 'gps'
                            ? 'Titik GPS diambil dari lokasi perangkat saat ini.'
                            : 'Titik GPS dipilih manual di peta.'
                      );
                      setEditing((prev) =>
                        prev
                          ? {
                              ...prev,
                              gpsLat: lat,
                              gpsLng: lng,
                              googleMapsUrl,
                            }
                          : prev
                      );
                    }}
                  />
                </div>
              </div>

              {/* Lokasi Penggunaan Freezer Default dengan Visual Koordinat & Google Maps Interaktif (hanya tampil saat edit pelanggan lama) */}
              {!isNew && (
              <div className="pt-4 border-t border-slate-200 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[#0284C7]" />
                      Lokasi Penggunaan Freezer Default
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Tentukan alamat outlet/pemasangan beserta titik koordinat &amp; peta interaktif agar otomatis terpakai saat transaksi.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyFromKtpLocation}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50"
                    >
                      <Copy className="w-3.5 h-3.5 text-[#0284C7]" />
                      Samakan dgn KTP
                    </button>
                    <button
                      type="button"
                      onClick={handleGeocodeUsageLocation}
                      disabled={usageGeoLoading}
                      className="min-h-[36px] px-2.5 rounded-lg border border-[#0284C7] bg-white text-[#0284C7] text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-sky-50 disabled:opacity-60"
                    >
                      {usageGeoLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      Cari dari Alamat
                    </button>
                    <button
                      type="button"
                      onClick={handleCaptureUsageGps}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-[#0369A1]"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      Ambil GPS Perangkat
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">Nama Usaha / Toko</label>
                    <input
                      value={editing.namaUsaha}
                      onChange={(e) => setEditing({ ...editing, namaUsaha: e.target.value })}
                      placeholder="Contoh: Frozen Food Barokah Solo"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">
                      Link Peta Lokasi Penggunaan (OpenStreetMap)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="url"
                        value={
                          editing.lokasiPenggunaanMapsUrl ||
                          buildGoogleMapsUrl(editing.lokasiPenggunaanLat, editing.lokasiPenggunaanLng)
                        }
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            lokasiPenggunaanMapsUrl: e.target.value,
                            googleMapsUrl: e.target.value || editing.googleMapsUrl,
                          })
                        }
                        placeholder="https://www.openstreetmap.org/?mlat=..."
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                      />
                      {(editing.lokasiPenggunaanMapsUrl ||
                        buildGoogleMapsUrl(editing.lokasiPenggunaanLat, editing.lokasiPenggunaanLng)) && (
                        <a
                          href={
                            editing.lokasiPenggunaanMapsUrl ||
                            buildGoogleMapsUrl(editing.lokasiPenggunaanLat, editing.lokasiPenggunaanLng)
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Buka di OpenStreetMap"
                          className="min-h-[44px] px-3 rounded-xl border border-[#0284C7] bg-sky-50 text-[#0284C7] inline-flex items-center justify-center hover:bg-sky-100 shrink-0"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#172B4D] mb-1">
                      Alamat Lokasi Penggunaan Freezer (Terpisah dari KTP)
                    </label>
                    <input
                      value={editing.lokasiPenggunaanDefault}
                      onChange={(e) =>
                        setEditing({ ...editing, lokasiPenggunaanDefault: e.target.value })
                      }
                      placeholder="Jl. Slamet Riyadi No. ..., Kel. ..., Kec. ..., Surakarta"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>

                {/* Visual Koordinat & Google Maps Interaktif untuk Lokasi Penggunaan Freezer Default */}
                <div className="rounded-xl border border-sky-200 bg-[#F8FAFC] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#0A2540]">
                        Visual Titik Koordinat &amp; Peta Lokasi Penggunaan Freezer
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {usageGeoLoading
                          ? 'Mencari koordinat lokasi penggunaan...'
                          : usageGeoStatus ||
                            'Cari alamat di peta, klik lokasi, atau geser pin marker agar titik lokasi freezer akurat.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {typeof editing.lokasiPenggunaanLat === 'number' &&
                      typeof editing.lokasiPenggunaanLng === 'number' &&
                      Number.isFinite(editing.lokasiPenggunaanLat) &&
                      Number.isFinite(editing.lokasiPenggunaanLng) ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-mono font-semibold text-emerald-700">
                          <MapPin className="w-3 h-3" />
                          {editing.lokasiPenggunaanLat.toFixed(6)}, {editing.lokasiPenggunaanLng.toFixed(6)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-medium text-amber-700">
                          Titik koordinat belum disetel
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Latitude Lokasi Freezer (Otomatis / Manual)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={editing.lokasiPenggunaanLat ?? ''}
                        onChange={(e) => {
                          const nextLat = e.target.value === '' ? null : Number(e.target.value);
                          const nextUrl = buildGoogleMapsUrl(nextLat, editing.lokasiPenggunaanLng);
                          setUsagePinMode('manual');
                          setEditing({
                            ...editing,
                            lokasiPenggunaanLat: nextLat,
                            lokasiPenggunaanMapsUrl: nextUrl,
                            googleMapsUrl: nextUrl || editing.googleMapsUrl,
                          });
                        }}
                        placeholder="-7.566600"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Longitude Lokasi Freezer (Otomatis / Manual)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={editing.lokasiPenggunaanLng ?? ''}
                        onChange={(e) => {
                          const nextLng = e.target.value === '' ? null : Number(e.target.value);
                          const nextUrl = buildGoogleMapsUrl(editing.lokasiPenggunaanLat, nextLng);
                          setUsagePinMode('manual');
                          setEditing({
                            ...editing,
                            lokasiPenggunaanLng: nextLng,
                            lokasiPenggunaanMapsUrl: nextUrl,
                            googleMapsUrl: nextUrl || editing.googleMapsUrl,
                          });
                        }}
                        placeholder="110.816700"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono"
                      />
                    </div>
                  </div>

                  <GoogleMapPicker
                    lat={editing.lokasiPenggunaanLat ?? editing.gpsLat}
                    lng={editing.lokasiPenggunaanLng ?? editing.gpsLng}
                    showSearch
                    reverseGeocodeOnMove
                    addressText={editing.lokasiPenggunaanDefault}
                    searchPlaceholder="Cari alamat toko / outlet lokasi penggunaan freezer..."
                    onAddressInputChange={(val) =>
                      setEditing((prev) =>
                        prev ? { ...prev, lokasiPenggunaanDefault: val } : prev
                      )
                    }
                    heightClass="h-[250px] sm:h-[290px]"
                    markerLabel="Lokasi Penggunaan Freezer Default (tahan & geser untuk presisi)"
                    helperText={
                      usagePinMode === 'manual'
                        ? 'Titik lokasi freezer disesuaikan manual lewat peta. Geser marker atau ganti ke mode Satelit untuk presisi tinggi.'
                        : usagePinMode === 'ktp'
                          ? 'Titik disalin dari KTP. Anda bisa menggeser marker jika lokasi pemasangan freezer berbeda.'
                          : 'Cari alamat di kotak peta, klik titik lokasi, atau tahan & geser marker ke posisi pemasangan freezer.'
                    }
                    onSelectLocation={({ lat, lng, googleMapsUrl, formattedAddress, source }) => {
                      setUsagePinMode(source === 'gps' ? 'gps' : source === 'search' ? 'auto' : 'manual');
                      setUsageGeoStatus(
                        source === 'marker-drag'
                          ? 'Titik lokasi penggunaan disesuaikan dengan menggeser marker.'
                          : source === 'gps'
                            ? 'Titik lokasi penggunaan diambil dari GPS perangkat.'
                            : source === 'search'
                              ? 'Titik & alamat lokasi penggunaan dipilih dari pencarian OpenStreetMap.'
                              : 'Titik lokasi penggunaan dipilih manual di peta.'
                      );
                      setEditing((prev) => {
                        if (!prev) return prev;
                        const shouldUpdateAddress =
                          Boolean(formattedAddress) &&
                          (source === 'search' || !prev.lokasiPenggunaanDefault.trim());
                        return {
                          ...prev,
                          lokasiPenggunaanDefault: shouldUpdateAddress
                            ? (formattedAddress as string)
                            : prev.lokasiPenggunaanDefault,
                          lokasiPenggunaanLat: lat,
                          lokasiPenggunaanLng: lng,
                          lokasiPenggunaanMapsUrl: googleMapsUrl,
                          googleMapsUrl: googleMapsUrl || prev.googleMapsUrl,
                        };
                      });
                    }}
                  />
                </div>
              </div>
              )}

              {/* Foto KTP (1 Slot: Foto KTP Depan) */}
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <h4 className="text-xs font-bold text-[#0A2540]">Foto KTP</h4>
                <PhotoUploader
                  labels={['Foto KTP Depan']}
                  values={[editing.fotoKtpDepan]}
                  onChange={([ktpD]) =>
                    setEditing({
                      ...editing,
                      fotoKtpDepan: ktpD || '',
                    })
                  }
                  entityType="customer"
                  entityId={editing.id}
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-[#F8FAFC] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  resetOcrState();
                  setEditing(null);
                }}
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
                {saving ? 'Menyimpan...' : 'Simpan Pelanggan'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PdfPreviewModal doc={pdfPreviewDoc} onClose={() => setPdfPreviewDoc(null)} />

      <ConfirmDeleteModal
        open={Boolean(deletingCustomer)}
        title="Hapus Data Pelanggan?"
        itemLabel={
          deletingCustomer
            ? `${deletingCustomer.nama} (${deletingCustomer.kodePelanggan})`
            : ''
        }
        description="Data biodata, alamat, dan foto KTP pelanggan ini akan dihapus permanen dari penyimpanan lokal dan Firestore."
        warningNote={(() => {
          if (!deletingCustomer) return undefined;
          const txCount = data.transactions.filter(
            (t) => t.customerId === deletingCustomer.id
          ).length;
          return txCount > 0
            ? `Perhatian: Pelanggan ini memiliki ${txCount} riwayat transaksi. Riwayat transaksi tidak otomatis dihapus.`
            : undefined;
        })()}
        loading={deleting}
        onCancel={() => setDeletingCustomer(null)}
        onConfirm={async () => {
          if (!deletingCustomer) return;
          setDeleting(true);
          try {
            await deleteRecord('customers', deletingCustomer.id);
            if (selectedDetail?.id === deletingCustomer.id) {
              setSelectedDetail(null);
            }
            if (editing?.id === deletingCustomer.id) {
              setEditing(null);
            }
            notify(`Pelanggan ${deletingCustomer.nama} berhasil dihapus.`, 'success');
            setDeletingCustomer(null);
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Gagal menghapus pelanggan.', 'error');
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
