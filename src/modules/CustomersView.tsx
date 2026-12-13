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
  RefreshCw,
  Save,
  ScanLine,
  Search,
  Sparkles,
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
  toUpperText,
  validateNik16,
  validateTanggalLahirDmy,
} from '../utils/format';
import { compressImageFile } from '../utils/imageCompress';
import { generateContractPdfPreview } from '../utils/pdfGenerator';
import { PhotoUploader } from '../components/PhotoUploader';
import { PdfPreviewModal, type PdfPreviewDoc } from '../components/PdfPreviewModal';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { SignaturePad } from '../components/SignaturePad';
import { prepareTransparentPdfSignatures } from '../utils/signatureBgRemove';
import { extractSignatureFromKtpDataUrl } from '../utils/ktpSignatureExtract';
import {
  GoogleLocationsOverviewMap,
  GoogleMapPicker,
  geocodeAddressViaProxy,
  type OverviewMapPoint,
} from '../components/GoogleMapPicker';
import { DecimalInput } from '../components/NumericInput';
import {
  OcrKtpError,
  requestKtpOcrWithRetry,
  sanitizeOcrErrorMessage,
} from '../utils/ocrKtpClient';
import {
  partitionAutomatedUpdates,
  type ConfirmableFieldCandidate,
} from '../utils/manualInputGuard';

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
  customerSignature: '',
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
    lat: number | null;
    lng: number | null;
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
  const [ocrConflictFields, setOcrConflictFields] = useState<
    Array<ConfirmableFieldCandidate<Extract<keyof Customer, string>> & { existingValue: string }>
  >([]);
  const [pendingExternalFields, setPendingExternalFields] = useState<
    Array<ConfirmableFieldCandidate<Extract<keyof Customer, string>> & { existingValue: string }>
  >([]);
  // AI KTP Signature Extraction state
  const [extractingKtpSig, setExtractingKtpSig] = useState(false);
  const [ktpSigStatus, setKtpSigStatus] = useState('');
  const [ktpSigError, setKtpSigError] = useState<string | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const ocrAbortReasonRef = useRef<'user' | 'timeout' | null>(null);
  const ocrInFlightRef = useRef(false);
  const lastOcrImageRef = useRef<{ dataUrl: string; mimeType: string } | null>(null);
  const editingRef = useRef<Customer | null>(null);
  editingRef.current = editing;
  const handledNavIntentRef = useRef<string | null>(null);

  // Manual-confirmed geocode KTP address state
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoStatus, setGeoStatus] = useState('');
  const [pinMode, setPinMode] = useState<'auto' | 'manual' | 'gps' | null>(null);
  const [pendingKtpGeoConfirm, setPendingKtpGeoConfirm] = useState<{
    lat: number;
    lng: number;
    googleMapsUrl: string;
  } | null>(null);

  // Default freezer usage location geocode & visual map state
  const [usageGeoLoading, setUsageGeoLoading] = useState(false);
  const [usageGeoStatus, setUsageGeoStatus] = useState('');
  const [usagePinMode, setUsagePinMode] = useState<'auto' | 'manual' | 'gps' | 'ktp' | null>(null);
  const [pendingUsageGeoConfirm, setPendingUsageGeoConfirm] = useState<{
    lat: number;
    lng: number;
    googleMapsUrl: string;
  } | null>(null);
  const [pendingUsageCopyConfirm, setPendingUsageCopyConfirm] = useState<{
    addr: string;
    lat: number | null;
    lng: number | null;
    mapsUrl: string;
  } | null>(null);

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

  const handleManualGeocodeKtp = async () => {
    const current = editingRef.current;
    if (!current || !ktpAddressQuery || ktpAddressQuery.length < 4) {
      notify('Lengkapi alamat KTP terlebih dahulu.', 'warning');
      return;
    }
    setGeoLoading(true);
    setGeoStatus('Mencari titik peta dari alamat KTP...');
    try {
      const res = await geocodeAddressViaProxy(ktpAddressQuery);
      if (res.found && res.result) {
        const lat = Number(res.result.lat.toFixed(6));
        const lng = Number(res.result.lng.toFixed(6));
        const mapsUrl = buildGoogleMapsUrl(lat, lng);
        const latest = editingRef.current;
        const hasManualCoords =
          latest &&
          typeof latest.gpsLat === 'number' &&
          typeof latest.gpsLng === 'number' &&
          (Math.abs(latest.gpsLat - lat) > 0.00001 || Math.abs(latest.gpsLng - lng) > 0.00001);

        if (hasManualCoords) {
          setPendingKtpGeoConfirm({ lat, lng, googleMapsUrl: mapsUrl });
          setGeoStatus('Koordinat baru ditemukan. Konfirmasi apakah ingin mengganti titik yang sudah ada.');
          notify('Koordinat baru ditemukan — konfirmasi sebelum menimpa titik manual.', 'info');
        } else {
          setPendingKtpGeoConfirm(null);
          setEditing((prev) =>
            prev
              ? {
                  ...prev,
                  gpsLat: lat,
                  gpsLng: lng,
                  googleMapsUrl: mapsUrl,
                }
              : prev
          );
          setPinMode('auto');
          setGeoStatus('Koordinat berhasil diperbarui dari alamat KTP.');
          notify('Koordinat peta diperbarui sesuai alamat KTP.', 'success');
        }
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
    const current = editingRef.current;
    if (!current) return;
    const query = (current.lokasiPenggunaanDefault || '').trim();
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
        const latest = editingRef.current;
        const hasManualCoords =
          latest &&
          typeof latest.lokasiPenggunaanLat === 'number' &&
          typeof latest.lokasiPenggunaanLng === 'number' &&
          (Math.abs(latest.lokasiPenggunaanLat - lat) > 0.00001 ||
            Math.abs(latest.lokasiPenggunaanLng - lng) > 0.00001);

        if (hasManualCoords) {
          setPendingUsageGeoConfirm({ lat, lng, googleMapsUrl: mapsUrl });
          setUsageGeoStatus('Titik baru ditemukan — konfirmasi jika ingin mengganti koordinat lokasi saat ini.');
          notify('Titik peta baru ditemukan — konfirmasi sebelum menimpa koordinat yang ada.', 'info');
        } else {
          setPendingUsageGeoConfirm(null);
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
        }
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
    if (!editingRef.current) return;
    if (!navigator.geolocation) {
      notify('Geolocation tidak tersedia di browser ini.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const mapsUrl = buildGoogleMapsUrl(lat, lng);
        setPendingUsageGeoConfirm(null);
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
    const current = editingRef.current;
    if (!current) return;
    const fullKtpAddr = ktpAddressQuery || current.alamatKtp.trim();
    const hasKtpCoords =
      typeof current.gpsLat === 'number' &&
      typeof current.gpsLng === 'number' &&
      Number.isFinite(current.gpsLat) &&
      Number.isFinite(current.gpsLng);
    if (!fullKtpAddr && !hasKtpCoords) {
      notify('Alamat atau titik koordinat KTP belum diisi.', 'warning');
      return;
    }
    const mapsUrl = hasKtpCoords
      ? buildGoogleMapsUrl(current.gpsLat, current.gpsLng)
      : current.googleMapsUrl || '';

    const existingAddr = (current.lokasiPenggunaanDefault || '').trim();
    const hasDifferentManualAddr = Boolean(existingAddr) && Boolean(fullKtpAddr) && existingAddr !== fullKtpAddr;
    const hasDifferentManualCoords =
      hasKtpCoords &&
      typeof current.lokasiPenggunaanLat === 'number' &&
      typeof current.lokasiPenggunaanLng === 'number' &&
      (Math.abs(current.lokasiPenggunaanLat - (current.gpsLat as number)) > 0.00001 ||
        Math.abs(current.lokasiPenggunaanLng - (current.gpsLng as number)) > 0.00001);

    if (hasDifferentManualAddr || hasDifferentManualCoords) {
      setPendingUsageCopyConfirm({
        addr: fullKtpAddr || existingAddr,
        lat: hasKtpCoords ? (current.gpsLat ?? null) : (current.lokasiPenggunaanLat ?? null),
        lng: hasKtpCoords ? (current.gpsLng ?? null) : (current.lokasiPenggunaanLng ?? null),
        mapsUrl: mapsUrl || current.lokasiPenggunaanMapsUrl || '',
      });
      notify('Kolom lokasi penggunaan sudah berisi data — konfirmasi sebelum menimpa.', 'info');
      return;
    }

    setPendingUsageCopyConfirm(null);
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
    const intentKey = `${navIntent.tab}:${navIntent.entityId || ''}:${navIntent.action || ''}`;
    if (handledNavIntentRef.current === intentKey) return;
    handledNavIntentRef.current = intentKey;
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
    if ((detailPinDraft.lat === null) !== (detailPinDraft.lng === null)) {
      notify('Isi kedua Latitude dan Longitude, atau kosongkan keduanya.', 'warning');
      return;
    }
    setSavingDetailPin(true);
    try {
      const updated = await upsertRecord('customers', {
        ...selectedDetail,
        lokasiPenggunaanLat: detailPinDraft.lat,
        lokasiPenggunaanLng: detailPinDraft.lng,
        lokasiPenggunaanMapsUrl: detailPinDraft.googleMapsUrl,
        gpsLat: detailPinDraft.lat === null ? selectedDetail.gpsLat : (selectedDetail.gpsLat ?? detailPinDraft.lat),
        gpsLng: detailPinDraft.lng === null ? selectedDetail.gpsLng : (selectedDetail.gpsLng ?? detailPinDraft.lng),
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
    ocrInFlightRef.current = false;
    lastOcrImageRef.current = null;
    setOcrLoading(false);
    setOcrStatus('');
    setOcrError(null);
    setOcrLastDurationSec(null);
    setOcrConfidence({});
    setHeldFields([]);
    setOcrConflictFields([]);
    setPendingExternalFields([]);
    setExtractingKtpSig(false);
    setKtpSigStatus('');
    setKtpSigError(null);
  };

  const handleExtractSignatureFromKtp = async () => {
    const current = editingRef.current;
    if (!current || extractingKtpSig) return;
    const ktpSource = current.fotoKtpDepan || lastOcrImageRef.current?.dataUrl || '';
    if (!ktpSource) {
      const msg = 'Upload Foto KTP Depan terlebih dahulu untuk mengekstrak tanda tangan.';
      setKtpSigError(msg);
      notify(msg, 'warning');
      return;
    }

    setExtractingKtpSig(true);
    setKtpSigError(null);
    setKtpSigStatus('Mendeteksi & mengekstrak tanda tangan dari KTP...');
    try {
      const extracted = await extractSignatureFromKtpDataUrl(ktpSource);
      setEditing((prev) =>
        prev
          ? {
              ...prev,
              customerSignature: extracted.dataUrl,
            }
          : prev
      );
      setKtpSigStatus(
        `TTD KTP diekstrak otomatis (akurasi ${extracted.confidence}% · PNG transparan)`
      );
      notify(
        'Tanda tangan berhasil diekstrak dari foto KTP! Klik "Simpan Pelanggan" untuk menyimpannya permanen ke cloud.',
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal mengekstrak tanda tangan dari KTP.';
      setKtpSigError(msg);
      setKtpSigStatus('');
      notify(msg, 'error');
    } finally {
      setExtractingKtpSig(false);
    }
  };

  const openCreate = () => {
    resetOcrState();
    setGeoStatus('');
    setPinMode(null);
    setPendingKtpGeoConfirm(null);
    setUsageGeoStatus('');
    setUsagePinMode(null);
    setPendingUsageGeoConfirm(null);
    setPendingUsageCopyConfirm(null);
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
    setGeoStatus('');
    setPinMode(null);
    setPendingKtpGeoConfirm(null);
    setUsageGeoStatus('');
    setUsagePinMode(null);
    setPendingUsageGeoConfirm(null);
    setPendingUsageCopyConfirm(null);
    setEditing({
      ...c,
      lokasiPenggunaanLat: c.lokasiPenggunaanLat ?? null,
      lokasiPenggunaanLng: c.lokasiPenggunaanLng ?? null,
      lokasiPenggunaanMapsUrl:
        c.lokasiPenggunaanMapsUrl ||
        buildGoogleMapsUrl(c.lokasiPenggunaanLat ?? null, c.lokasiPenggunaanLng ?? null),
      customerSignature: c.customerSignature || '',
    });
    setIsNew(false);
  };

  const handleContactPicker = async () => {
    const navContacts = (navigator as unknown as {
      contacts?: { select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> };
    }).contacts;
    if (!navContacts || !editingRef.current) {
      notify('Contact Picker API hanya didukung pada browser mobile tertentu (Chrome Android).', 'info');
      return;
    }
    try {
      const picked = await navContacts.select(['name', 'tel'], { multiple: false });
      if (picked?.[0]) {
        const tel = normalizeIndonesianPhone(picked[0].tel?.[0] || '');
        const pickedName = (picked[0].name?.[0] || '').trim();
        const current = editingRef.current;
        if (!current) return;
        const candidates: Array<ConfirmableFieldCandidate<Extract<keyof Customer, string>>> = [];
        if (pickedName) candidates.push({ key: 'nama', label: 'Nama Lengkap', value: pickedName });
        if (tel) {
          candidates.push({ key: 'noHp', label: 'No. HP / Telepon', value: tel });
          candidates.push({ key: 'noWa', label: 'No. WhatsApp', value: tel });
        }
        const { safeEmptyUpdates, conflictCandidates } = partitionAutomatedUpdates(
          current as unknown as Record<string, unknown>,
          candidates
        );
        if (Object.keys(safeEmptyUpdates).length > 0) {
          setEditing((prev) => (prev ? { ...prev, ...safeEmptyUpdates } : prev));
        }
        if (conflictCandidates.length > 0) {
          setPendingExternalFields(conflictCandidates);
          notify('Sebagian data kontak ditahan karena kolom sudah terisi manual. Silakan konfirmasi.', 'info');
        } else {
          notify('Kontak berhasil dipilih.', 'success');
        }
      }
    } catch {
      notify('Pemilihan kontak dibatalkan.', 'info');
    }
  };

  const handleCancelOcr = () => {
    ocrAbortReasonRef.current = 'user';
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    ocrInFlightRef.current = false;
    setOcrLoading(false);
    setOcrStatus('');
    setOcrError('Pemindaian dibatalkan. Foto KTP tetap tersimpan — klik "COBA SCAN KEMBALI" atau isi biodata secara manual.');
  };

  const runOcrWithPreparedImage = async (
    imageDataUrl: string,
    mimeType: string,
    controller: AbortController,
    startedAt: number
  ) => {
    const result = await requestKtpOcrWithRetry({
      imageBase64: imageDataUrl,
      mimeType,
      signal: controller.signal,
      onStatus: (msg) => {
        if (!controller.signal.aborted && ocrAbortRef.current === controller) {
          setOcrStatus(msg);
        }
      },
    });

    if (controller.signal.aborted) return;

    const ocr = result.data;
    if (!ocr.isValidKtp) {
      setOcrError(
        'Gambar terdeteksi bukan e-KTP Indonesia yang jelas. Pastikan seluruh kartu KTP terlihat terang & tidak buram.'
      );
      notify('Gambar terdeteksi bukan e-KTP Indonesia yang jelas. Silakan ulangi foto.', 'warning');
    }

    const confMap: OcrConfidenceMap = {};
    const nextHeld: Array<{ label: string; custKey: keyof Customer; value: string; confidence: number }> = [];
    const ocrCandidates: Array<ConfirmableFieldCandidate<Extract<keyof Customer, string>>> = [];

    for (const mapping of KTP_FIELD_TO_CUSTOMER) {
      const field = ocr[mapping.ocrKey];
      if (!field) continue;
      confMap[mapping.ocrKey] = field;
      const val = String(field.value || '').trim();
      const conf = Number(field.confidence || 0);

      if (!val) continue;

      if (conf < 50) {
        nextHeld.push({ label: mapping.label, custKey: mapping.custKey, value: val, confidence: conf });
      } else if (ocr.isValidKtp) {
        if (mapping.custKey === 'jenisKelamin') {
          const norm = val.toLowerCase().includes('perempuan')
            ? 'Perempuan'
            : val.toLowerCase().includes('laki')
              ? 'Laki-laki'
              : '';
          if (norm) {
            ocrCandidates.push({
              key: 'jenisKelamin',
              label: mapping.label,
              value: norm,
              confidence: conf,
            });
          }
        } else if (mapping.custKey === 'nik') {
          const cleanNik = val.replace(/\D/g, '').slice(0, 16);
          if (cleanNik) {
            ocrCandidates.push({
              key: 'nik',
              label: mapping.label,
              value: cleanNik,
              confidence: conf,
            });
          }
        } else {
          ocrCandidates.push({
            key: mapping.custKey as Extract<keyof Customer, string>,
            label: mapping.label,
            value: val,
            confidence: conf,
          });
        }
      }
    }

    const currentRecord = (editingRef.current || {}) as unknown as Record<string, unknown>;
    const { safeEmptyUpdates, conflictCandidates } = partitionAutomatedUpdates(
      currentRecord,
      ocrCandidates
    );

    setOcrConfidence(confMap);
    setHeldFields(nextHeld);
    setOcrConflictFields(conflictCandidates);
    setEditing((prev) =>
      prev
        ? {
            ...prev,
            fotoKtpDepan: imageDataUrl,
            ...(safeEmptyUpdates as Partial<Customer>),
          }
        : prev
    );
    const elapsedSec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
    setOcrLastDurationSec(elapsedSec);

    const lowCount = Object.values(confMap).filter((f) => f && f.confidence >= 50 && f.confidence < 80).length;
    if (ocr.isValidKtp) {
      notify(
        `OCR KTP selesai (${elapsedSec} dtk)! ${lowCount > 0 ? `${lowCount} field ditandai kuning (<80%). ` : ''}${
          nextHeld.length > 0 ? `${nextHeld.length} field ditahan (<50%). ` : ''
        }${conflictCandidates.length > 0 ? `${conflictCandidates.length} field manual dipertahankan hingga dikonfirmasi.` : ''}`,
        'success'
      );
    }
  };

  const handleOcrKtpFile = async (file?: File) => {
    if (!file || !editing || ocrInFlightRef.current) return;
    ocrInFlightRef.current = true;

    const controller = new AbortController();
    ocrAbortRef.current = controller;
    ocrAbortReasonRef.current = null;

    const startedAt = Date.now();
    setOcrLoading(true);
    setOcrError(null);
    setOcrLastDurationSec(null);
    setOcrStatus('Mengompresi foto KTP...');
    setHeldFields([]);

    try {
      const compressed = await compressImageFile(file, {
        maxDimensionPx: 960,
        quality: 0.76,
      });

      if (controller.signal.aborted) return;

      lastOcrImageRef.current = {
        dataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
      };

      // Attach KTP front photo immediately and preserve it regardless of OCR result
      setEditing((prev) => (prev ? { ...prev, fotoKtpDepan: compressed.dataUrl } : prev));

      await runOcrWithPreparedImage(compressed.dataUrl, compressed.mimeType, controller, startedAt);
    } catch (err) {
      if (err instanceof OcrKtpError && err.isUserAborted) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError' && ocrAbortReasonRef.current === 'user') {
        return;
      }
      const friendlyMsg = sanitizeOcrErrorMessage(
        err instanceof Error ? err.message : '',
        err instanceof OcrKtpError ? err.status : undefined
      );
      setOcrError(friendlyMsg);
      notify(friendlyMsg, 'error');
    } finally {
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
        ocrInFlightRef.current = false;
        setOcrLoading(false);
        setOcrStatus('');
      }
    }
  };

  const handleRetryOcrScan = async () => {
    if (!editing || ocrInFlightRef.current) return;
    const savedPhoto = lastOcrImageRef.current?.dataUrl || editing.fotoKtpDepan;
    if (!savedPhoto) {
      notify('Pilih atau ambil foto KTP terlebih dahulu sebelum memindai ulang.', 'warning');
      return;
    }

    const mimeMatch = savedPhoto.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
    const resolvedMime =
      lastOcrImageRef.current?.mimeType || (mimeMatch ? mimeMatch[1].toLowerCase() : 'image/jpeg');
    lastOcrImageRef.current = { dataUrl: savedPhoto, mimeType: resolvedMime };

    ocrInFlightRef.current = true;
    const controller = new AbortController();
    ocrAbortRef.current = controller;
    ocrAbortReasonRef.current = null;

    const startedAt = Date.now();
    setOcrLoading(true);
    setOcrError(null);
    setOcrLastDurationSec(null);
    setOcrStatus('Menyiapkan pemindaian ulang KTP...');
    setHeldFields([]);

    try {
      await runOcrWithPreparedImage(savedPhoto, resolvedMime, controller, startedAt);
    } catch (err) {
      if (err instanceof OcrKtpError && err.isUserAborted) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError' && ocrAbortReasonRef.current === 'user') {
        return;
      }
      const friendlyMsg = sanitizeOcrErrorMessage(
        err instanceof Error ? err.message : '',
        err instanceof OcrKtpError ? err.status : undefined
      );
      setOcrError(friendlyMsg);
      notify(friendlyMsg, 'error');
    } finally {
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
        ocrInFlightRef.current = false;
        setOcrLoading(false);
        setOcrStatus('');
      }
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
      const previousCustomerSig = !isNew
        ? data.customers.find((c) => c.id === editing.id)?.customerSignature || ''
        : '';
      const saved = await upsertRecord('customers', {
        ...editing,
        kodePelanggan: toUpperText(editing.kodePelanggan) || editing.kodePelanggan,
        nama: toUpperText(editing.nama),
        tempatLahir: toUpperText(editing.tempatLahir),
        alamatKtp: toUpperText(editing.alamatKtp),
        rtRw: toUpperText(editing.rtRw),
        kelurahanDesa: toUpperText(editing.kelurahanDesa),
        kecamatan: toUpperText(editing.kecamatan),
        kabupatenKota: toUpperText(editing.kabupatenKota),
        provinsi: toUpperText(editing.provinsi),
        agama: toUpperText(editing.agama),
        statusPerkawinan: toUpperText(editing.statusPerkawinan),
        pekerjaan: toUpperText(editing.pekerjaan),
        kewarganegaraan: toUpperText(editing.kewarganegaraan),
        berlakuHingga: toUpperText(editing.berlakuHingga),
        lokasiPenggunaanDefault: toUpperText(editing.lokasiPenggunaanDefault),
        namaUsaha: toUpperText(editing.namaUsaha),
        catatan: toUpperText(editing.catatan),
        customerSignature: editing.customerSignature || '',
        noHp: normHp,
        noWa: normWa,
        lokasiPenggunaanLat: usageLat,
        lokasiPenggunaanLng: usageLng,
        lokasiPenggunaanMapsUrl: resolvedUsageMapsUrl,
        googleMapsUrl: resolvedPrimaryMapsUrl,
      });
      if (saved.customerSignature) {
        const custTxIds = new Set(
          data.transactions.filter((t) => t.customerId === saved.id).map((t) => t.id)
        );
        const sigsToSync = data.transaction_signatures.filter(
          (s) =>
            custTxIds.has(s.transactionId) &&
            (!s.customerSignature ||
              (previousCustomerSig && s.customerSignature === previousCustomerSig)) &&
            s.customerSignature !== saved.customerSignature
        );
        for (const s of sigsToSync) {
          await upsertRecord('transaction_signatures', {
            ...s,
            customerSignature: saved.customerSignature,
            customerName: saved.nama,
          });
        }
      }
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
    if (!f) return 'border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400';
    if (f.confidence < 80 && f.confidence >= 50) return 'border-amber-400/60 bg-amber-500/15 text-amber-100 placeholder:text-slate-400';
    if (f.confidence >= 80) return 'border-emerald-400/50 bg-emerald-500/12 text-emerald-100 placeholder:text-slate-400';
    return 'border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400';
  };

  const getConfidenceNote = (ocrKey: keyof Omit<KtpOcrResult, 'isValidKtp'>) => {
    const f = ocrConfidence[ocrKey];
    if (!f) return null;
    if (f.confidence >= 80) {
      return <span className="text-[11px] text-emerald-300 font-mono">OCR {f.confidence}%</span>;
    }
    if (f.confidence >= 50) {
      return (
        <span className="text-[11px] text-amber-300 font-medium">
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
          <h2 className="text-lg font-bold text-slate-100">Data Pelanggan</h2>
          <p className="text-xs text-slate-400">
            Total {data.customers.length} pelanggan · {mappedCustomerPoints.length} bertitik GPS · Scan OCR e-KTP
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowOverviewMap((v) => !v)}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              showOverviewMap
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 border-cyan-300/40 text-white shadow-[0_0_14px_rgba(56,189,248,0.3)]'
                : 'bg-[#111B2E] border-sky-400/25 text-white hover:bg-white/10'
            }`}
          >
            <MapPin className="w-4 h-4 text-cyan-300" />
            {showOverviewMap ? 'Tutup Peta' : `Peta Pelanggan (${mappedCustomerPoints.length})`}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Pelanggan
          </button>
        </div>
      </div>

      {/* Interactive Overview Google Map for Customers */}
      {showOverviewMap && (
        <div className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-cyan-300" />
                Peta Interaktif Lokasi Pelanggan (OpenStreetMap)
              </h3>
              <p className="text-[11px] text-slate-400">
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
      <div className="bg-[#111B2E]/90 backdrop-blur-md rounded-2xl border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-3.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, NIK 16 digit, kode pelanggan, WA, atau lokasi usaha..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-sm focus:outline-none focus:border-sky-400 focus:bg-[#0B1836]"
          />
        </div>
      </div>

      {/* Customer Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#111B2E]/80 backdrop-blur-md border border-dashed border-sky-400/25 p-8 text-center">
          <p className="text-sm font-semibold text-slate-100">Belum ada data pelanggan</p>
          <p className="mt-1 text-xs text-slate-400">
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
                className="rounded-2xl bg-[#111B2E]/90 backdrop-blur-md border border-sky-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_10px_28px_rgba(0,0,0,0.32)] p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-14 h-14 rounded-xl bg-white/10 border border-sky-400/20 overflow-hidden shrink-0 flex items-center justify-center">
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
                    <div className="text-xs font-mono text-slate-400">
                      {c.kodePelanggan} · {activeCount > 0 ? `${activeCount} sewa aktif` : `${custTxs.length} transaksi`}
                    </div>
                    <h3 className="text-sm font-bold text-slate-100 truncate">{c.nama}</h3>
                    <p className="text-xs font-mono text-slate-300 truncate">
                      NIK: {c.nik || '-'} · WA: {c.noWa || c.noHp || '-'}
                    </p>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {c.namaUsaha ? `${c.namaUsaha} — ` : ''}
                      {c.lokasiPenggunaanDefault || c.alamatKtp || '-'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        navigateWithIntent({ tab: 'transactions', action: `new-for-customer:${c.id}` })
                      }
                      className="min-h-[38px] px-2.5 rounded-lg bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-xs font-semibold inline-flex items-center gap-1 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)]"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      Sewa Baru
                    </button>
                    {c.noWa && (
                      <a
                        href={buildWhatsAppLink(c.noWa, `Halo ${c.nama}, ini dari SEWAin Aja Freezer SOC.`)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] px-2.5 rounded-lg border border-sky-400/20 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 inline-flex items-center gap-1"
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
                      className="min-h-[38px] px-2.5 rounded-lg border border-sky-400/20 text-xs font-semibold text-slate-100 hover:bg-white/10"
                    >
                      Timeline
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(c)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-sky-400/20 text-slate-300 hover:bg-white/10 flex items-center justify-center"
                      aria-label="Edit pelanggan"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingCustomer(c)}
                      className="min-h-[38px] min-w-[38px] rounded-lg border border-sky-400/20 text-slate-400 hover:text-rose-300 hover:bg-rose-500/20 flex items-center justify-center"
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
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedDetail(null)}
        >
          <div
            className="w-full max-w-xl bg-[#131F35] rounded-t-3xl sm:rounded-2xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-cyan-300">{selectedDetail.kodePelanggan}</p>
                <h3 className="text-base font-bold text-slate-100">{selectedDetail.nama}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10"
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
                          customer: customerSnapshot,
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
                  className="min-h-[42px] px-3 rounded-xl border border-sky-400/25 text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white/10"
                >
                  <FileText className="w-4 h-4 text-cyan-300" />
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
                  className="min-h-[42px] px-3 rounded-xl border border-sky-400/25 text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white/10"
                >
                  <Wallet className="w-4 h-4 text-emerald-300" />
                  Alokasi Bayar
                </button>
              </div>

              {/* Biodata & Lokasi */}
              <div className="rounded-xl border border-sky-400/20 p-3.5 text-xs space-y-1.5">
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
                        <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 border border-sky-400/30 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-300">
                          <MapPin className="w-3 h-3" />
                          {effLat.toFixed(6)}, {effLng.toFixed(6)}
                        </span>
                      )}
                      {effUrl && (
                        <a
                          href={effUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-cyan-300 font-semibold underline"
                        >
                          Buka Lokasi di OpenStreetMap <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  );
                })()}
                {selectedDetail.customerSignature && (
                  <div className="pt-2 border-t border-white/10">
                    <p className="text-[11px] font-semibold text-slate-300 mb-1">
                      Tanda Tangan Digital Pelanggan:
                    </p>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1.5">
                      <img
                        src={selectedDetail.customerSignature}
                        alt={`Tanda tangan ${selectedDetail.nama}`}
                        className="h-14 w-auto object-contain"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Interactive Draggable Google Map for Default Freezer Usage Location */}
              <div className="rounded-xl border border-sky-400/20 bg-[#0B1220] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-cyan-300" />
                      Peta Lokasi Penggunaan Freezer Default (Pin Dapat Digeser)
                    </h4>
                    <p className="text-[11px] text-slate-400">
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
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Latitude Lokasi Default
                    </label>
                    <DecimalInput
                      value={
                        detailPinDraft
                          ? detailPinDraft.lat
                          : (selectedDetail.lokasiPenggunaanLat ?? selectedDetail.gpsLat ?? null)
                      }
                      onChange={(nextLat) => {
                        const currentLng =
                          detailPinDraft !== null
                            ? detailPinDraft.lng
                            : (selectedDetail.lokasiPenggunaanLng ?? selectedDetail.gpsLng ?? null);
                        setDetailPinDraft({
                          lat: nextLat,
                          lng: currentLng,
                          googleMapsUrl: buildGoogleMapsUrl(nextLat, currentLng),
                        });
                      }}
                      placeholder="-7.566600"
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      Longitude Lokasi Default
                    </label>
                    <DecimalInput
                      value={
                        detailPinDraft
                          ? detailPinDraft.lng
                          : (selectedDetail.lokasiPenggunaanLng ?? selectedDetail.gpsLng ?? null)
                      }
                      onChange={(nextLng) => {
                        const currentLat =
                          detailPinDraft !== null
                            ? detailPinDraft.lat
                            : (selectedDetail.lokasiPenggunaanLat ?? selectedDetail.gpsLat ?? null);
                        setDetailPinDraft({
                          lat: currentLat,
                          lng: nextLng,
                          googleMapsUrl: buildGoogleMapsUrl(currentLat, nextLng),
                        });
                      }}
                      placeholder="110.816700"
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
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
                <h4 className="text-xs font-bold text-white">Timeline Aktivitas Pelanggan</h4>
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
                    return <p className="text-xs text-slate-400">Belum ada riwayat transaksi atau pembayaran.</p>;
                  }
                  return (
                    <div className="divide-y divide-white/10 rounded-xl border border-sky-400/20">
                      {events.map((ev) => (
                        <div key={ev.id} className="p-3 text-xs">
                          <p className="font-mono text-slate-400">{formatDateId(ev.date)}</p>
                          <p className="font-semibold text-slate-100 mt-0.5">{ev.title}</p>
                          <p className="text-slate-300">{ev.desc}</p>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-sky-400/20 bg-[#0B1220] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDeletingCustomer(selectedDetail)}
                className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-rose-300 hover:bg-rose-500/20 inline-flex items-center gap-1.5"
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
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)]"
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
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl bg-[#131F35] rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 border-b border-sky-400/20 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-100">
                  {isNew ? 'Tambah Pelanggan Baru' : `Edit Pelanggan ${editing.kodePelanggan}`}
                </h3>
                <p className="text-xs text-slate-400">Scan e-KTP AI untuk autofill biodata otomatis</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetOcrState();
                  setEditing(null);
                }}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* OCR KTP Scanner Panel */}
              <div className="rounded-2xl bg-gradient-to-r from-[#0C2650] to-[#0A1E42] border border-sky-400/25 text-white p-4 space-y-3">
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
                      className={`min-h-[44px] px-3.5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-xs font-semibold inline-flex items-center gap-1.5 ${
                        ocrLoading ? 'opacity-80 pointer-events-none' : 'cursor-pointer hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)]'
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
                      <>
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
                        {!ocrError && (editing.fotoKtpDepan || lastOcrImageRef.current) && (
                          <button
                            type="button"
                            disabled={ocrLoading}
                            onClick={handleRetryOcrScan}
                            className="min-h-[44px] px-3.5 rounded-xl bg-sky-400/20 border border-sky-400/35/40 text-sky-100 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-sky-400/30 disabled:opacity-60"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            COBA SCAN KEMBALI
                          </button>
                        )}
                      </>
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
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>
                      Data KTP berhasil diekstrak dalam <strong className="font-mono">{ocrLastDurationSec} dtk</strong>. Silakan periksa field di bawah.
                    </span>
                  </div>
                )}

                {!ocrLoading && ocrError && (
                  <div className="rounded-xl bg-red-500/20 border border-red-400/40 px-3 py-2.5 text-xs text-red-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                      <span>{ocrError}</span>
                    </div>
                    {(editing.fotoKtpDepan || lastOcrImageRef.current) && (
                      <button
                        type="button"
                        disabled={ocrLoading}
                        onClick={handleRetryOcrScan}
                        className="min-h-[38px] px-3.5 rounded-lg bg-cyan-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-cyan-400 shrink-0 disabled:opacity-60"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        COBA SCAN KEMBALI
                      </button>
                    )}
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
                            className="px-2 py-1 rounded bg-amber-400 text-[#050C1C] font-semibold shrink-0"
                          >
                            Terapkan
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {ocrConflictFields.length > 0 && (
                  <div className="rounded-xl bg-sky-500/20 border border-sky-400/40 p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-sky-100 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-300" />
                        Isian manual dipertahankan! Konfirmasi jika ingin mengganti dengan hasil OCR:
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing((prev) => {
                              if (!prev) return prev;
                              const patch: Partial<Customer> = {};
                              for (const item of ocrConflictFields) {
                                (patch as Record<string, unknown>)[item.key] = item.value;
                              }
                              return { ...prev, ...patch };
                            });
                            setOcrConflictFields([]);
                          }}
                          className="px-2.5 py-1 rounded bg-sky-400 text-[#050C1C] font-bold"
                        >
                          Terapkan Semua
                        </button>
                        <button
                          type="button"
                          onClick={() => setOcrConflictFields([])}
                          className="px-2.5 py-1 rounded bg-white/15 text-white font-semibold"
                        >
                          Pertahankan Manual
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {ocrConflictFields.map((cf) => (
                        <div key={cf.key} className="flex flex-wrap items-center justify-between gap-2 bg-black/25 rounded-lg px-2.5 py-1.5">
                          <div className="min-w-0">
                            <span className="font-semibold">{cf.label}:</span>{' '}
                            <span className="text-slate-300">Manual: {cf.existingValue}</span>{' '}
                            <span className="text-sky-200">&rarr; OCR: <strong>{cf.value}</strong></span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditing((prev) =>
                                  prev ? ({ ...prev, [cf.key]: cf.value } as Customer) : prev
                                );
                                setOcrConflictFields((prev) => prev.filter((x) => x.key !== cf.key));
                              }}
                              className="px-2 py-1 rounded bg-sky-400 text-[#050C1C] font-semibold"
                            >
                              Terapkan
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOcrConflictFields((prev) => prev.filter((x) => x.key !== cf.key))
                              }
                              className="px-2 py-1 rounded bg-white/15 text-white font-semibold"
                            >
                              Abaikan
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {pendingExternalFields.length > 0 && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-amber-200">
                      Konfirmasi data dari Kontak (kolom sudah berisi input manual):
                    </p>
                    <button
                      type="button"
                      onClick={() => setPendingExternalFields([])}
                      className="text-slate-300 font-semibold hover:underline"
                    >
                      Tutup
                    </button>
                  </div>
                  {pendingExternalFields.map((cf) => (
                    <div key={cf.key} className="flex flex-wrap items-center justify-between gap-2 bg-[#131F35] rounded-lg border border-amber-400/30 px-2.5 py-1.5">
                      <span>
                        <strong>{cf.label}</strong>: &ldquo;{cf.existingValue}&rdquo; &rarr; &ldquo;{cf.value}&rdquo;
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing((prev) =>
                              prev ? ({ ...prev, [cf.key]: cf.value } as Customer) : prev
                            );
                            setPendingExternalFields((prev) => prev.filter((x) => x.key !== cf.key));
                          }}
                          className="px-2.5 py-1 rounded bg-amber-500 text-white font-semibold"
                        >
                          Terapkan
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingExternalFields((prev) => prev.filter((x) => x.key !== cf.key))
                          }
                          className="px-2.5 py-1 rounded border border-sky-400/25 text-slate-200 font-semibold"
                        >
                          Pertahankan
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Identitas Utama */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-100 mb-1">Kode Pelanggan</label>
                  <input
                    value={editing.kodePelanggan}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, kodePelanggan: e.target.value } : prev))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 bg-[#0B1220] text-sm font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">NIK (16 Digit)</label>
                    {getConfidenceNote('nik')}
                  </div>
                  <input
                    value={editing.nik}
                    maxLength={16}
                    inputMode="numeric"
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '').slice(0, 16);
                      setEditing((prev) => (prev ? { ...prev, nik: val } : prev));
                    }}
                    placeholder="3372xxxxxxxxxxxx"
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono ${getFieldHighlight('nik')}`}
                  />
                  {nikValidation && (
                    <p
                      className={`mt-1 text-[11px] flex items-center gap-1 ${
                        nikValidation.valid ? 'text-emerald-300' : 'text-rose-300'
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
                    <label className="text-xs font-semibold text-slate-100">Nama Lengkap sesuai KTP *</label>
                    {getConfidenceNote('nama')}
                  </div>
                  <input
                    required
                    value={editing.nama}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, nama: e.target.value } : prev))
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('nama')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">No. HP / Telepon</label>
                    <button
                      type="button"
                      onClick={handleContactPicker}
                      className="text-[11px] font-semibold text-cyan-300 inline-flex items-center gap-1 hover:underline"
                    >
                      <Contact className="w-3.5 h-3.5" /> Pilih Kontak
                    </button>
                  </div>
                  <input
                    type="tel"
                    value={editing.noHp}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, noHp: e.target.value } : prev))
                    }
                    placeholder="0812xxxxxxxx"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">No. WhatsApp</label>
                    <button
                      type="button"
                      onClick={() =>
                        setEditing((prev) =>
                          prev && prev.noHp ? { ...prev, noWa: prev.noHp } : prev
                        )
                      }
                      className="text-[11px] font-semibold text-cyan-300 inline-flex items-center gap-1 hover:underline"
                    >
                      <Copy className="w-3 h-3" /> Samakan dgn No. HP
                    </button>
                  </div>
                  <input
                    type="tel"
                    value={editing.noWa}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, noWa: e.target.value } : prev))
                    }
                    placeholder="0812xxxxxxxx"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm font-mono"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Tempat Lahir</label>
                    {getConfidenceNote('tempatLahir')}
                  </div>
                  <input
                    value={editing.tempatLahir}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, tempatLahir: e.target.value } : prev))
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('tempatLahir')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Tanggal Lahir (DD-MM-YYYY)</label>
                    {getConfidenceNote('tanggalLahir')}
                  </div>
                  <input
                    value={editing.tanggalLahir}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, tanggalLahir: e.target.value } : prev))
                    }
                    placeholder="17-08-1990"
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono ${getFieldHighlight('tanggalLahir')}`}
                  />
                  {dobValidation && !dobValidation.valid && (
                    <p className="mt-1 text-[11px] text-rose-300">{dobValidation.message}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Jenis Kelamin</label>
                    {getConfidenceNote('jenisKelamin')}
                  </div>
                  <select
                    value={editing.jenisKelamin}
                    onChange={(e) => {
                      const val = e.target.value as Customer['jenisKelamin'];
                      setEditing((prev) => (prev ? { ...prev, jenisKelamin: val } : prev));
                    }}
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm bg-[#0B1220] text-white ${getFieldHighlight('jenisKelamin')}`}
                  >
                    <option value="">-- Pilih --</option>
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Agama</label>
                    {getConfidenceNote('agama')}
                  </div>
                  <input
                    value={editing.agama}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, agama: e.target.value } : prev))
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('agama')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Status Perkawinan</label>
                    {getConfidenceNote('statusPerkawinan')}
                  </div>
                  <input
                    value={editing.statusPerkawinan}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, statusPerkawinan: e.target.value } : prev))
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('statusPerkawinan')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Pekerjaan</label>
                    {getConfidenceNote('pekerjaan')}
                  </div>
                  <input
                    value={editing.pekerjaan}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, pekerjaan: e.target.value } : prev))
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('pekerjaan')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Kewarganegaraan</label>
                    {getConfidenceNote('kewarganegaraan')}
                  </div>
                  <input
                    value={editing.kewarganegaraan}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, kewarganegaraan: e.target.value } : prev))
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kewarganegaraan')}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-100">Berlaku Hingga</label>
                    {getConfidenceNote('berlakuHingga')}
                  </div>
                  <input
                    value={editing.berlakuHingga}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, berlakuHingga: e.target.value } : prev))
                    }
                    className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('berlakuHingga')}`}
                  />
                </div>
              </div>

              {/* Alamat KTP Lengkap */}
              <div className="pt-4 border-t border-sky-400/20 space-y-3">
                <h4 className="text-xs font-bold text-white">Alamat Lengkap sesuai KTP</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-100">Alamat / Jalan / Dukuh</label>
                      {getConfidenceNote('alamat')}
                    </div>
                    <input
                      value={editing.alamatKtp}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, alamatKtp: e.target.value } : prev))
                      }
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('alamat')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-100">RT / RW</label>
                      {getConfidenceNote('rtRw')}
                    </div>
                    <input
                      value={editing.rtRw}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, rtRw: e.target.value } : prev))
                      }
                      placeholder="001/002"
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm font-mono ${getFieldHighlight('rtRw')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-100">Kelurahan / Desa</label>
                      {getConfidenceNote('kelurahanDesa')}
                    </div>
                    <input
                      value={editing.kelurahanDesa}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, kelurahanDesa: e.target.value } : prev))
                      }
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kelurahanDesa')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-100">Kecamatan</label>
                      {getConfidenceNote('kecamatan')}
                    </div>
                    <input
                      value={editing.kecamatan}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, kecamatan: e.target.value } : prev))
                      }
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kecamatan')}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-100">Kabupaten / Kota</label>
                      {getConfidenceNote('kabupatenKota')}
                    </div>
                    <input
                      value={editing.kabupatenKota}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, kabupatenKota: e.target.value } : prev))
                      }
                      className={`w-full min-h-[44px] px-3 rounded-xl border text-sm ${getFieldHighlight('kabupatenKota')}`}
                    />
                  </div>
                </div>

                {/* Koordinat Alamat KTP & Visual Google Maps Picker */}
                <div className="rounded-xl border border-sky-400/20 bg-[#0B1220] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-white">
                        Koordinat &amp; Peta Alamat KTP (OpenStreetMap)
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {geoLoading
                          ? 'Mencari koordinat dari alamat KTP...'
                          : geoStatus || 'Ketik koordinat manual, geser marker di peta, atau klik "Cari dari Alamat KTP".'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleManualGeocodeKtp}
                      disabled={geoLoading}
                      className="min-h-[36px] px-3 rounded-lg border border-cyan-400/45 bg-[#131F35] text-cyan-300 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-sky-500/20 disabled:opacity-60"
                    >
                      {geoLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crosshair className="w-3.5 h-3.5" />
                      )}
                      Cari dari Alamat KTP
                    </button>
                  </div>

                  {pendingKtpGeoConfirm && (
                    <div className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Titik baru ditemukan ({pendingKtpGeoConfirm.lat.toFixed(6)}, {pendingKtpGeoConfirm.lng.toFixed(6)}). Ganti koordinat yang sudah ada?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = pendingKtpGeoConfirm;
                            setEditing((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    gpsLat: next.lat,
                                    gpsLng: next.lng,
                                    googleMapsUrl: next.googleMapsUrl,
                                  }
                                : prev
                            );
                            setPinMode('auto');
                            setPendingKtpGeoConfirm(null);
                            setGeoStatus('Koordinat baru dari alamat KTP diterapkan.');
                          }}
                          className="px-2.5 py-1 rounded bg-amber-500 text-white font-semibold"
                        >
                          Terapkan
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingKtpGeoConfirm(null)}
                          className="px-2.5 py-1 rounded border border-amber-400/45 bg-amber-500/20 text-amber-200 font-semibold"
                        >
                          Pertahankan Manual
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Latitude (Manual / Pin)
                      </label>
                      <DecimalInput
                        value={editing.gpsLat}
                        onChange={(nextLat) => {
                          setPendingKtpGeoConfirm(null);
                          setEditing((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  gpsLat: nextLat,
                                  googleMapsUrl: buildGoogleMapsUrl(nextLat, prev.gpsLng),
                                }
                              : prev
                          );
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
                        value={editing.gpsLng}
                        onChange={(nextLng) => {
                          setPendingKtpGeoConfirm(null);
                          setEditing((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  gpsLng: nextLng,
                                  googleMapsUrl: buildGoogleMapsUrl(prev.gpsLat, nextLng),
                                }
                              : prev
                          );
                        }}
                        placeholder="110.816700"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <GoogleMapPicker
                    lat={editing.gpsLat}
                    lng={editing.gpsLng}
                    reverseGeocodeOnMove={false}
                    heightClass="h-[230px] sm:h-[260px]"
                    markerLabel="Geser marker untuk menentukan titik GPS pelanggan secara akurat"
                    helperText={
                      pinMode === 'manual'
                        ? 'Titik disesuaikan manual lewat marker peta. Anda masih bisa menggeser pin untuk akurasi.'
                        : 'Jika titik kurang akurat, tahan & geser marker di peta (gunakan mode Satelit untuk presisi tinggi).'
                    }
                    onSelectLocation={({ lat, lng, googleMapsUrl, source }) => {
                      setPendingKtpGeoConfirm(null);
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
              <div className="pt-4 border-t border-sky-400/20 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-cyan-300" />
                      Lokasi Penggunaan Freezer Default
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Tentukan alamat outlet/pemasangan beserta titik koordinat &amp; peta interaktif agar tersedia sebagai pilihan saat transaksi.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyFromKtpLocation}
                      className="min-h-[36px] px-2.5 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-white/10"
                    >
                      <Copy className="w-3.5 h-3.5 text-cyan-300" />
                      Samakan dgn KTP
                    </button>
                    <button
                      type="button"
                      onClick={handleGeocodeUsageLocation}
                      disabled={usageGeoLoading}
                      className="min-h-[36px] px-2.5 rounded-lg border border-cyan-400/45 bg-[#131F35] text-cyan-300 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-sky-500/20 disabled:opacity-60"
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
                      className="min-h-[36px] px-2.5 rounded-lg bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 border border-sky-300/35 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 hover:from-sky-300 hover:to-blue-500 shadow-[0_0_16px_rgba(56,189,248,0.28)]"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      Ambil GPS Perangkat
                    </button>
                  </div>
                </div>

                {pendingUsageCopyConfirm && (
                  <div className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Lokasi penggunaan sudah terisi manual. Timpa dengan alamat &amp; koordinat KTP (&ldquo;{pendingUsageCopyConfirm.addr}&rdquo;)?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const c = pendingUsageCopyConfirm;
                          setEditing((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  lokasiPenggunaanDefault: c.addr,
                                  lokasiPenggunaanLat: c.lat,
                                  lokasiPenggunaanLng: c.lng,
                                  lokasiPenggunaanMapsUrl: c.mapsUrl || prev.lokasiPenggunaanMapsUrl,
                                }
                              : prev
                          );
                          setUsagePinMode('ktp');
                          setPendingUsageCopyConfirm(null);
                          setUsageGeoStatus('Alamat & titik koordinat disalin dari data KTP.');
                        }}
                        className="px-2.5 py-1 rounded bg-amber-500 text-white font-semibold"
                      >
                        Timpa dgn KTP
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingUsageCopyConfirm(null)}
                        className="px-2.5 py-1 rounded border border-amber-400/45 bg-amber-500/20 text-amber-200 font-semibold"
                      >
                        Pertahankan Manual
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-100 mb-1">Nama Usaha / Toko</label>
                    <input
                      value={editing.namaUsaha}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, namaUsaha: e.target.value } : prev))
                      }
                      placeholder="Contoh: Frozen Food Barokah Solo"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-100 mb-1">
                      Link Peta Lokasi Penggunaan (OpenStreetMap)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="url"
                        data-preserve-case="true"
                        value={
                          editing.lokasiPenggunaanMapsUrl ||
                          buildGoogleMapsUrl(editing.lokasiPenggunaanLat, editing.lokasiPenggunaanLng)
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditing((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  lokasiPenggunaanMapsUrl: val,
                                  googleMapsUrl: val || prev.googleMapsUrl,
                                }
                              : prev
                          );
                        }}
                        placeholder="https://www.openstreetmap.org/?mlat=..."
                        className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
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
                          className="min-h-[44px] px-3 rounded-xl border border-cyan-400/45 bg-sky-500/15 text-cyan-300 inline-flex items-center justify-center hover:bg-sky-500/25 shrink-0"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-100 mb-1">
                      Alamat Lokasi Penggunaan Freezer (Terpisah dari KTP)
                    </label>
                    <input
                      value={editing.lokasiPenggunaanDefault}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev ? { ...prev, lokasiPenggunaanDefault: e.target.value } : prev
                        )
                      }
                      placeholder="Jl. Slamet Riyadi No. ..., Kel. ..., Kec. ..., Surakarta"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-sky-400/25 text-sm"
                    />
                  </div>
                </div>

                {pendingUsageGeoConfirm && (
                  <div className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Koordinat baru ditemukan ({pendingUsageGeoConfirm.lat.toFixed(6)}, {pendingUsageGeoConfirm.lng.toFixed(6)}). Ganti koordinat lokasi saat ini?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = pendingUsageGeoConfirm;
                          setEditing((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  lokasiPenggunaanLat: next.lat,
                                  lokasiPenggunaanLng: next.lng,
                                  lokasiPenggunaanMapsUrl: next.googleMapsUrl,
                                  googleMapsUrl: prev.googleMapsUrl || next.googleMapsUrl,
                                }
                              : prev
                          );
                          setUsagePinMode('auto');
                          setPendingUsageGeoConfirm(null);
                          setUsageGeoStatus('Koordinat baru lokasi penggunaan diterapkan.');
                        }}
                        className="px-2.5 py-1 rounded bg-amber-500 text-white font-semibold"
                      >
                        Terapkan
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingUsageGeoConfirm(null)}
                        className="px-2.5 py-1 rounded border border-amber-400/45 bg-amber-500/20 text-amber-200 font-semibold"
                      >
                        Pertahankan Manual
                      </button>
                    </div>
                  </div>
                )}

                {/* Visual Koordinat & Google Maps Interaktif untuk Lokasi Penggunaan Freezer Default */}
                <div className="rounded-xl border border-sky-400/30 bg-[#0B1220] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-white">
                        Visual Titik Koordinat &amp; Peta Lokasi Penggunaan Freezer
                      </p>
                      <p className="text-[11px] text-slate-400">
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
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-1 text-[11px] font-mono font-semibold text-emerald-300">
                          <MapPin className="w-3 h-3" />
                          {editing.lokasiPenggunaanLat.toFixed(6)}, {editing.lokasiPenggunaanLng.toFixed(6)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 border border-amber-400/30 px-2.5 py-1 text-[11px] font-medium text-amber-300">
                          Titik koordinat belum disetel
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Latitude Lokasi Freezer (Manual / Pin)
                      </label>
                      <DecimalInput
                        value={editing.lokasiPenggunaanLat}
                        onChange={(nextLat) => {
                          setUsagePinMode('manual');
                          setPendingUsageGeoConfirm(null);
                          setEditing((prev) => {
                            if (!prev) return prev;
                            const nextUrl = buildGoogleMapsUrl(nextLat, prev.lokasiPenggunaanLng);
                            return {
                              ...prev,
                              lokasiPenggunaanLat: nextLat,
                              lokasiPenggunaanMapsUrl: nextUrl,
                              googleMapsUrl: nextUrl || prev.googleMapsUrl,
                            };
                          });
                        }}
                        placeholder="-7.566600"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Longitude Lokasi Freezer (Manual / Pin)
                      </label>
                      <DecimalInput
                        value={editing.lokasiPenggunaanLng}
                        onChange={(nextLng) => {
                          setUsagePinMode('manual');
                          setPendingUsageGeoConfirm(null);
                          setEditing((prev) => {
                            if (!prev) return prev;
                            const nextUrl = buildGoogleMapsUrl(prev.lokasiPenggunaanLat, nextLng);
                            return {
                              ...prev,
                              lokasiPenggunaanLng: nextLng,
                              lokasiPenggunaanMapsUrl: nextUrl,
                              googleMapsUrl: nextUrl || prev.googleMapsUrl,
                            };
                          });
                        }}
                        placeholder="110.816700"
                        className="w-full min-h-[40px] px-3 rounded-lg border border-sky-400/25 bg-[#0B1220] text-white placeholder:text-slate-400 text-xs font-mono"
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
                      setPendingUsageGeoConfirm(null);
                      setUsagePinMode(source === 'gps' ? 'gps' : source === 'search' ? 'auto' : 'manual');
                      setUsageGeoStatus(
                        source === 'marker-drag'
                          ? 'Titik lokasi penggunaan disesuaikan dengan menggeser marker.'
                          : source === 'gps'
                            ? 'Titik lokasi penggunaan diambil dari GPS perangkat.'
                            : source === 'search'
                              ? 'Titik lokasi penggunaan dipilih dari pencarian OpenStreetMap.'
                              : 'Titik lokasi penggunaan dipilih manual di peta.'
                      );
                      setEditing((prev) => {
                        if (!prev) return prev;
                        return {
                          ...prev,
                          lokasiPenggunaanDefault: formattedAddress
                            ? formattedAddress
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
              <div className="pt-4 border-t border-sky-400/20 space-y-2">
                <h4 className="text-xs font-bold text-white">Foto KTP</h4>
                <PhotoUploader
                  labels={['Foto KTP Depan']}
                  values={[editing.fotoKtpDepan]}
                  onChange={([ktpD]) => {
                    if (!ktpD) {
                      lastOcrImageRef.current = null;
                    } else {
                      const mimeMatch = ktpD.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
                      lastOcrImageRef.current = {
                        dataUrl: ktpD,
                        mimeType: mimeMatch ? mimeMatch[1].toLowerCase() : 'image/jpeg',
                      };
                    }
                    setEditing((prev) =>
                      prev
                        ? {
                            ...prev,
                            fotoKtpDepan: ktpD || '',
                          }
                        : prev
                    );
                  }}
                  entityType="customer"
                  entityId={editing.id}
                />
              </div>

              {/* Tanda Tangan Digital Pelanggan */}
              <div className="pt-4 border-t border-sky-400/20 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Tanda Tangan Digital Pelanggan
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Otomatis terintegrasi ke transaksi sewa &amp; dokumen PDF (Invoice / Surat Perjanjian) serta tersimpan permanen di Cloud.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={extractingKtpSig || !editing.fotoKtpDepan}
                      onClick={() => void handleExtractSignatureFromKtp()}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500/25 via-sky-500/25 to-emerald-500/25 border border-cyan-400/45 text-cyan-200 hover:from-cyan-500/35 hover:to-emerald-500/35 text-xs font-semibold inline-flex items-center gap-1.5 shadow-[0_0_12px_rgba(56,189,248,0.2)] disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
                      title={
                        editing.fotoKtpDepan
                          ? 'Ekstrak tanda tangan asli langsung dari foto KTP yang sudah diunggah (PNG transparan)'
                          : 'Unggah Foto KTP Depan terlebih dahulu untuk mengaktifkan ekstraksi TTD AI'
                      }
                    >
                      {extractingKtpSig ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                      )}
                      {extractingKtpSig ? 'Mengekstrak TTD...' : 'Ekstrak TTD dari KTP (AI)'}
                    </button>
                    {editing.customerSignature && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" />
                        TTD Tersimpan
                      </span>
                    )}
                  </div>
                </div>

                {!editing.fotoKtpDepan && (
                  <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-400/25 rounded-lg px-2.5 py-1.5">
                    Unggah <strong>Foto KTP Depan</strong> (di atas atau via Scan OCR KTP) untuk mengaktifkan tombol <strong>Ekstrak TTD dari KTP (AI)</strong>.
                  </p>
                )}

                {ktpSigStatus && !ktpSigError && (
                  <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                    {extractingKtpSig ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{ktpSigStatus}</span>
                  </p>
                )}

                {ktpSigError && (
                  <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{ktpSigError}</span>
                  </p>
                )}

                <SignaturePad
                  label="Tanda Tangan Penyewa / Pelanggan"
                  value={editing.customerSignature || ''}
                  onChange={(sig) => {
                    setKtpSigError(null);
                    setEditing((prev) => (prev ? { ...prev, customerSignature: sig } : prev));
                  }}
                  height={130}
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-sky-400/20 bg-[#0B1220] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  resetOcrState();
                  setEditing(null);
                }}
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
