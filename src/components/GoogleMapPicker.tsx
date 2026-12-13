import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Check,
  Crosshair,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Move,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { buildGoogleMapsUrl } from '../utils/format';

export const SOLO_DEFAULT_CENTER = { lat: -7.5666, lng: 110.8167 };

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const SATELLITE_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const SATELLITE_ATTRIBUTION =
  'Tiles &copy; Esri &middot; &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

function isValidCoord(lat?: number | null, lng?: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  );
}

function safeInvalidateSize(map: L.Map | null) {
  if (!map) return;
  try {
    const container = map.getContainer();
    if (!container || !container.isConnected) return;
    if (!(map as unknown as { _mapPane?: HTMLElement })._mapPane) return;
    map.invalidateSize({ animate: false });
  } catch {
    // Ignore invalidateSize errors on detached/unmounting Leaflet instances
  }
}

function createPinIcon(variant: 'primary' | 'pending' | 'selected'): L.DivIcon {
  const fill =
    variant === 'selected' ? '#0F172A' : variant === 'pending' ? '#F59E0B' : '#0284C7';
  const stroke =
    variant === 'selected' ? '#38BDF8' : variant === 'pending' ? '#92400E' : '#0A2540';
  const size = variant === 'selected' ? 38 : 34;

  return L.divIcon({
    className: 'sewain-leaflet-pin',
    html: `
      <div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 3px 5px rgba(15,23,42,0.35));cursor:grab;">
        <svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${fill}" stroke="${stroke}" stroke-width="1.6">
          <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
          <circle cx="12" cy="9" r="3" fill="#FFFFFF" stroke="none"/>
        </svg>
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size - 2],
    popupAnchor: [0, -(size - 4)],
  });
}

export interface GeocodeProxyResult {
  lat: number;
  lng: number;
  formattedAddress: string;
  placeId?: string;
}

interface SuggestItem {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  lat: number;
  lng: number;
}

export async function geocodeAddressViaProxy(
  address: string,
  signal?: AbortSignal
): Promise<{ found: boolean; result: GeocodeProxyResult | null; error?: string }> {
  const clean = address.trim();
  if (clean.length < 3) return { found: false, result: null };

  try {
    const res = await fetch(`/api/geocode?address=${encodeURIComponent(clean)}`, { signal });
    const payload = (await res.json().catch(() => ({}))) as {
      found?: boolean;
      result?: GeocodeProxyResult | null;
      error?: string;
    };
    if (!res.ok) {
      return {
        found: false,
        result: null,
        error: typeof payload.error === 'string' ? payload.error : 'Gagal mencari koordinat alamat.',
      };
    }
    return { found: Boolean(payload.found && payload.result), result: payload.result || null };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
    return { found: false, result: null, error: 'Gagal menghubungi layanan pencarian alamat OpenStreetMap.' };
  }
}

export async function reverseGeocodeViaProxy(
  lat: number,
  lng: number
): Promise<string | null> {
  try {
    const res = await fetch(`/api/geocode?latlng=${encodeURIComponent(`${lat},${lng}`)}`);
    if (!res.ok) return null;
    const payload = (await res.json().catch(() => ({}))) as {
      found?: boolean;
      result?: GeocodeProxyResult | null;
    };
    return payload.found && payload.result?.formattedAddress ? payload.result.formattedAddress : null;
  } catch {
    return null;
  }
}

async function fetchOsmSuggestions(query: string, signal?: AbortSignal): Promise<SuggestItem[]> {
  const clean = query.trim();
  if (clean.length < 3) return [];
  try {
    const res = await fetch(`/api/geocode?suggest=${encodeURIComponent(clean)}`, { signal });
    if (!res.ok) return [];
    const payload = (await res.json().catch(() => ({}))) as {
      suggestions?: Array<{
        placeId?: string;
        mainText?: string;
        secondaryText?: string;
        formattedAddress?: string;
        lat?: number;
        lng?: number;
      }>;
    };
    return (payload.suggestions || [])
      .filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number' && s.formattedAddress)
      .map((s, idx) => ({
        placeId: s.placeId || `osm-${idx}`,
        mainText: s.mainText || s.formattedAddress || '',
        secondaryText: s.secondaryText || '',
        fullText: s.formattedAddress || s.mainText || '',
        lat: s.lat as number,
        lng: s.lng as number,
      }));
  } catch {
    return [];
  }
}

interface GoogleMapPickerProps {
  lat?: number | null;
  lng?: number | null;
  addressText?: string;
  showSearch?: boolean;
  reverseGeocodeOnMove?: boolean;
  searchPlaceholder?: string;
  helperText?: string;
  heightClass?: string;
  markerLabel?: string;
  onSelectLocation: (loc: {
    lat: number;
    lng: number;
    googleMapsUrl: string;
    formattedAddress?: string;
    source: 'search' | 'map-click' | 'marker-drag' | 'gps';
  }) => void;
  onAddressInputChange?: (value: string) => void;
}

export const GoogleMapPicker: React.FC<GoogleMapPickerProps> = ({
  lat,
  lng,
  addressText = '',
  showSearch = true,
  reverseGeocodeOnMove = true,
  searchPlaceholder = 'Cari alamat di OpenStreetMap (contoh: Jl. Slamet Riyadi, Solo)...',
  helperText,
  heightClass = 'h-[260px] sm:h-[300px]',
  markerLabel = 'Lokasi',
  onSelectLocation,
  onAddressInputChange,
}) => {
  const hasPin = isValidCoord(lat, lng);
  const center = useMemo(
    () => (hasPin ? { lat: lat as number, lng: lng as number } : SOLO_DEFAULT_CENTER),
    [hasPin, lat, lng]
  );

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const skipNextPanRef = useRef(false);
  const lastCoordsKeyRef = useRef('');
  const onSelectLocationRef = useRef(onSelectLocation);
  const reverseGeocodeOnMoveRef = useRef(reverseGeocodeOnMove);
  const markerLabelRef = useRef(markerLabel);

  useEffect(() => {
    onSelectLocationRef.current = onSelectLocation;
  }, [onSelectLocation]);

  useEffect(() => {
    reverseGeocodeOnMoveRef.current = reverseGeocodeOnMove;
  }, [reverseGeocodeOnMove]);

  useEffect(() => {
    markerLabelRef.current = markerLabel;
  }, [markerLabel]);

  const [mapType, setMapType] = useState<'roadmap' | 'hybrid'>('roadmap');
  const [searchValue, setSearchValue] = useState(addressText);
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [pendingAddressSuggestion, setPendingAddressSuggestion] = useState<{
    address: string;
    lat: number;
    lng: number;
    googleMapsUrl: string;
    source: 'search' | 'map-click' | 'marker-drag' | 'gps';
  } | null>(null);
  const [localPin, setLocalPin] = useState<{ lat: number; lng: number } | null>(
    hasPin ? { lat: lat as number, lng: lng as number } : null
  );

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchRef = useRef(false);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const searchValueRef = useRef(searchValue);
  useEffect(() => {
    searchValueRef.current = searchValue;
  }, [searchValue]);

  const prevAddressTextRef = useRef(addressText);
  useEffect(() => {
    if (prevAddressTextRef.current !== addressText) {
      prevAddressTextRef.current = addressText;
      setSearchValue(addressText);
    }
  }, [addressText]);

  useEffect(() => {
    if (isValidCoord(lat, lng)) {
      setLocalPin({ lat: lat as number, lng: lng as number });
    } else {
      setLocalPin(null);
    }
  }, [lat, lng]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handlePinMoved = useCallback(
    async (nextLat: number, nextLng: number, source: 'map-click' | 'marker-drag') => {
      const mapsUrl = buildGoogleMapsUrl(nextLat, nextLng);
      skipNextPanRef.current = true;
      setLocalPin({ lat: nextLat, lng: nextLng });

      onSelectLocationRef.current({
        lat: nextLat,
        lng: nextLng,
        googleMapsUrl: mapsUrl,
        source,
      });

      if (reverseGeocodeOnMoveRef.current) {
        setResolvingAddress(true);
        setStatusMessage('Mencari saran alamat dari titik peta OpenStreetMap...');
        try {
          const rev = await reverseGeocodeViaProxy(nextLat, nextLng);
          if (rev) {
            setPendingAddressSuggestion({
              address: rev,
              lat: nextLat,
              lng: nextLng,
              googleMapsUrl: mapsUrl,
              source,
            });
            setStatusMessage('Saran alamat dari titik peta tersedia — konfirmasi jika ingin menerapkan.');
          } else {
            setPendingAddressSuggestion(null);
            setStatusMessage('Koordinat diperbarui. Alamat manual tetap dipertahankan.');
          }
        } finally {
          setResolvingAddress(false);
        }
      } else {
        setStatusMessage('Koordinat pin diperbarui.');
      }
    },
    []
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [center.lat, center.lng],
      zoom: hasPin ? 17 : 13,
      zoomControl: true,
    });

    const initialLayer = L.tileLayer(OSM_TILE_URL, {
      attribution: OSM_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current = initialLayer;

    const marker = L.marker([center.lat, center.lng], {
      draggable: true,
      icon: createPinIcon(hasPin ? 'primary' : 'pending'),
      title: markerLabelRef.current,
    }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      void handlePinMoved(pos.lat, pos.lng, 'marker-drag');
    });

    map.on('click', (evt: L.LeafletMouseEvent) => {
      const { lat: nextLat, lng: nextLng } = evt.latlng;
      marker.setLatLng([nextLat, nextLng]);
      marker.setIcon(createPinIcon('primary'));
      void handlePinMoved(nextLat, nextLng, 'map-click');
    });

    mapRef.current = map;
    markerRef.current = marker;

    let disposed = false;
    // Ensure crisp rendering inside modals / dynamic containers
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!disposed && mapRef.current === map) {
              safeInvalidateSize(map);
            }
          })
        : null;
    if (resizeObserver && mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }
    const t1 = window.setTimeout(() => {
      if (!disposed && mapRef.current === map) safeInvalidateSize(map);
    }, 120);
    const t2 = window.setTimeout(() => {
      if (!disposed && mapRef.current === map) safeInvalidateSize(map);
    }, 400);

    return () => {
      disposed = true;
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      resizeObserver?.disconnect();
      try {
        map.remove();
      } catch {
        // Ignore cleanup errors
      }
      mapRef.current = null;
      tileLayerRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch between OpenStreetMap standard and Satellite tiles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const nextLayer = L.tileLayer(
      mapType === 'hybrid' ? SATELLITE_TILE_URL : OSM_TILE_URL,
      {
        attribution: mapType === 'hybrid' ? SATELLITE_ATTRIBUTION : OSM_ATTRIBUTION,
        maxZoom: 19,
      }
    ).addTo(map);
    tileLayerRef.current = nextLayer;
  }, [mapType]);

  // Sync external lat/lng updates to Leaflet marker & camera
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    const effLat = localPin?.lat ?? center.lat;
    const effLng = localPin?.lng ?? center.lng;
    const confirmed = hasPin || localPin !== null;

    marker.setLatLng([effLat, effLng]);
    marker.setIcon(createPinIcon(confirmed ? 'primary' : 'pending'));

    if (!confirmed) return;
    const key = `${effLat.toFixed(6)},${effLng.toFixed(6)}`;
    if (lastCoordsKeyRef.current === key) return;
    lastCoordsKeyRef.current = key;

    if (skipNextPanRef.current) {
      skipNextPanRef.current = false;
      return;
    }

    const currentZoom = map.getZoom();
    map.setView([effLat, effLng], currentZoom < 16 ? 17 : currentZoom, { animate: true });
  }, [center.lat, center.lng, hasPin, localPin]);

  // Debounced OpenStreetMap autocomplete suggestions
  useEffect(() => {
    if (!showSearch) return;
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const q = searchValue.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      setSearching(true);
      try {
        const list = await fetchOsmSuggestions(q, controller.signal);
        setSuggestions(list);
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchValue, showSearch]);

  const handleApplyPendingAddress = () => {
    if (!pendingAddressSuggestion) return;
    const { address, lat: pLat, lng: pLng, googleMapsUrl, source } = pendingAddressSuggestion;
    skipNextFetchRef.current = true;
    setSearchValue(address);
    onAddressInputChange?.(address);
    onSelectLocationRef.current({
      lat: pLat,
      lng: pLng,
      googleMapsUrl,
      formattedAddress: address,
      source,
    });
    setPendingAddressSuggestion(null);
    setStatusMessage('Alamat dari peta diterapkan.');
  };

  const handleSelectSuggestion = (item: SuggestItem) => {
    skipNextFetchRef.current = true;
    setDropdownOpen(false);
    setSuggestions([]);
    setPendingAddressSuggestion(null);
    setSearchValue(item.fullText);
    setLocalPin({ lat: item.lat, lng: item.lng });
    setStatusMessage('Lokasi dipilih dari OpenStreetMap.');

    if (mapRef.current && markerRef.current) {
      markerRef.current.setLatLng([item.lat, item.lng]);
      markerRef.current.setIcon(createPinIcon('primary'));
      mapRef.current.setView([item.lat, item.lng], 17, { animate: true });
    }

    onAddressInputChange?.(item.fullText);
    onSelectLocation({
      lat: item.lat,
      lng: item.lng,
      googleMapsUrl: buildGoogleMapsUrl(item.lat, item.lng),
      formattedAddress: item.fullText,
      source: 'search',
    });
  };

  const handleManualGeocodeSearch = async () => {
    const q = searchValue.trim();
    if (q.length < 3) return;
    setSearching(true);
    setDropdownOpen(false);
    setStatusMessage('');
    try {
      const res = await geocodeAddressViaProxy(q);
      if (res.found && res.result) {
        const { lat: nextLat, lng: nextLng, formattedAddress } = res.result;
        const mapsUrl = buildGoogleMapsUrl(nextLat, nextLng);
        setLocalPin({ lat: nextLat, lng: nextLng });
        if (mapRef.current && markerRef.current) {
          markerRef.current.setLatLng([nextLat, nextLng]);
          markerRef.current.setIcon(createPinIcon('primary'));
          mapRef.current.setView([nextLat, nextLng], 17, { animate: true });
        }
        onSelectLocation({
          lat: nextLat,
          lng: nextLng,
          googleMapsUrl: mapsUrl,
          source: 'search',
        });
        if (formattedAddress && formattedAddress.trim().toLowerCase() !== q.toLowerCase()) {
          setPendingAddressSuggestion({
            address: formattedAddress,
            lat: nextLat,
            lng: nextLng,
            googleMapsUrl: mapsUrl,
            source: 'search',
          });
        } else {
          setPendingAddressSuggestion(null);
        }
        setStatusMessage('Titik ditemukan pada peta OpenStreetMap. Teks alamat manual tetap dipertahankan.');
      } else {
        setStatusMessage(
          res.error || 'Alamat tidak ditemukan di OpenStreetMap. Coba geser pin secara manual.'
        );
      }
    } finally {
      setSearching(false);
    }
  };

  const handleLocateMyGps = () => {
    if (!navigator.geolocation) {
      setStatusMessage('Browser tidak mendukung GPS perangkat.');
      return;
    }
    setLocatingGps(true);
    setStatusMessage('Mengambil posisi GPS perangkat...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        const mapsUrl = buildGoogleMapsUrl(nextLat, nextLng);
        setLocalPin({ lat: nextLat, lng: nextLng });

        if (mapRef.current && markerRef.current) {
          markerRef.current.setLatLng([nextLat, nextLng]);
          markerRef.current.setIcon(createPinIcon('primary'));
          mapRef.current.setView([nextLat, nextLng], 17, { animate: true });
        }

        onSelectLocation({
          lat: nextLat,
          lng: nextLng,
          googleMapsUrl: mapsUrl,
          source: 'gps',
        });

        if (reverseGeocodeOnMoveRef.current) {
          const rev = (await reverseGeocodeViaProxy(nextLat, nextLng)) || undefined;
          if (rev) {
            setPendingAddressSuggestion({
              address: rev,
              lat: nextLat,
              lng: nextLng,
              googleMapsUrl: mapsUrl,
              source: 'gps',
            });
          }
        }
        setStatusMessage(`GPS akurat (±${Math.round(pos.coords.accuracy)} m).`);
        setLocatingGps(false);
      },
      (err) => {
        setStatusMessage(`Gagal mengakses GPS: ${err.message}`);
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleFocusPin = () => {
    const map = mapRef.current;
    if (!map) return;
    const effLat = localPin?.lat ?? (hasPin ? (lat as number) : SOLO_DEFAULT_CENTER.lat);
    const effLng = localPin?.lng ?? (hasPin ? (lng as number) : SOLO_DEFAULT_CENTER.lng);
    map.setView([effLat, effLng], 17, { animate: true });
    safeInvalidateSize(map);
  };

  const displayedLat = localPin?.lat ?? (hasPin ? (lat as number) : null);
  const displayedLng = localPin?.lng ?? (hasPin ? (lng as number) : null);
  const mapsUrl = isValidCoord(displayedLat, displayedLng)
    ? buildGoogleMapsUrl(displayedLat, displayedLng)
    : '';

  return (
    <div className="space-y-2.5">
      {showSearch && (
        <div ref={wrapperRef} className="relative">
          <div className="relative flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchValue}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchValue(val);
                  setDropdownOpen(true);
                  onAddressInputChange?.(val);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleManualGeocodeSearch();
                  }
                }}
                placeholder={searchPlaceholder}
                className="w-full min-h-[42px] pl-9 pr-9 rounded-lg border border-sky-400/25 bg-[#091329] text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/50 focus:border-cyan-400"
              />
              {searching ? (
                <Loader2 className="w-4 h-4 text-cyan-300 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              ) : searchValue ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchValue('');
                    setSuggestions([]);
                    onAddressInputChange?.('');
                  }}
                  className="p-1 text-slate-400 hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  aria-label="Hapus pencarian alamat"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void handleManualGeocodeSearch()}
              disabled={searching || searchValue.trim().length < 3}
              className="min-h-[42px] px-3 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-500 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              Cari
            </button>
          </div>

          {dropdownOpen && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 mt-1 bg-[#0B152C] border border-sky-400/30 rounded-xl shadow-2xl z-[1100] max-h-60 overflow-y-auto divide-y divide-white/10">
              {suggestions.map((item) => (
                <button
                  key={item.placeId}
                  type="button"
                  onClick={() => handleSelectSuggestion(item)}
                  className="w-full text-left px-3 py-2.5 hover:bg-sky-500/15 flex items-start gap-2.5 transition-colors cursor-pointer"
                >
                  <MapPin className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {item.mainText}
                    </div>
                    {item.secondaryText && (
                      <div className="text-[11px] text-slate-400 truncate">
                        {item.secondaryText}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Map Canvas Container */}
      <div
        className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-sky-400/30 bg-[#091226] shadow-inner`}
      >
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {/* Top-right Map Type Toggle */}
        <div className="absolute top-2.5 right-2.5 z-[400] flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMapType((prev) => (prev === 'roadmap' ? 'hybrid' : 'roadmap'))}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0B152C]/92 backdrop-blur border border-sky-400/30 shadow-sm text-[11px] font-semibold text-sky-100 hover:bg-[#13254A] inline-flex items-center gap-1.5 cursor-pointer"
            title="Ganti tampilan peta"
          >
            <Layers className="w-3.5 h-3.5 text-cyan-300" />
            {mapType === 'roadmap' ? 'Satelit' : 'Peta OSM'}
          </button>
        </div>

        {/* Bottom-left Action Controls */}
        <div className="absolute bottom-7 left-2.5 z-[400] flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleLocateMyGps}
            disabled={locatingGps}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-sky-600/95 text-white shadow-sm text-[11px] font-semibold hover:bg-sky-500 inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            {locatingGps ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Crosshair className="w-3.5 h-3.5" />
            )}
            GPS Saya
          </button>

          {isValidCoord(displayedLat, displayedLng) && (
            <button
              type="button"
              onClick={handleFocusPin}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0B152C]/92 backdrop-blur border border-sky-400/30 shadow-sm text-[11px] font-semibold text-sky-100 hover:bg-[#13254A] inline-flex items-center gap-1 cursor-pointer"
              title="Pusatkan peta ke pin"
            >
              <Navigation className="w-3.5 h-3.5 text-cyan-300" />
              Fokus Pin
            </button>
          )}
        </div>

        {/* Bottom-right Open in OpenStreetMap */}
        {mapsUrl && (
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute bottom-7 right-2.5 z-[400] min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0B152C]/92 backdrop-blur border border-sky-400/30 shadow-sm text-[11px] font-semibold text-cyan-300 hover:bg-[#13254A] inline-flex items-center gap-1"
          >
            Buka Peta
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      {/* Pending address suggestion confirmation banner */}
      {pendingAddressSuggestion && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-500/15 p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-amber-200">
              Saran alamat dari peta ditemukan (input manual Anda tetap aman):
            </p>
            <p className="text-[11px] text-amber-100/90 break-words mt-0.5">
              {pendingAddressSuggestion.address}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleApplyPendingAddress}
              className="min-h-[34px] px-2.5 rounded-lg bg-sky-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-sky-500 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Gunakan Alamat Ini
            </button>
            <button
              type="button"
              onClick={() => setPendingAddressSuggestion(null)}
              className="min-h-[34px] px-2.5 rounded-lg border border-amber-400/35 bg-white/[0.06] text-amber-200 text-[11px] font-semibold hover:bg-white/10 cursor-pointer"
            >
              Abaikan
            </button>
          </div>
        </div>
      )}

      {/* Footer helper & live coordinates */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex items-center gap-1.5 min-w-0">
          {resolvingAddress ? (
            <Loader2 className="w-3.5 h-3.5 text-cyan-300 animate-spin shrink-0" />
          ) : (
            <Move className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
          )}
          <span className="truncate">
            {statusMessage ||
              helperText ||
              'Klik peta atau geser pin untuk menyesuaikan titik lokasi (OpenStreetMap).'}
          </span>
        </div>
        {isValidCoord(displayedLat, displayedLng) ? (
          <span className="font-mono tabular-nums text-cyan-200 font-semibold">
            {(displayedLat as number).toFixed(6)}, {(displayedLng as number).toFixed(6)}
          </span>
        ) : (
          <span className="font-mono text-amber-300 font-semibold">
            Belum dipilih (geser pin kuning)
          </span>
        )}
      </div>
    </div>
  );
};

export interface OverviewMapPoint {
  id: string;
  title: string;
  subtitle: string;
  address: string;
  lat: number;
  lng: number;
  badge?: string;
}

interface GoogleLocationsOverviewMapProps {
  points: OverviewMapPoint[];
  heightClass?: string;
  emptyText?: string;
  onMarkerDragEnd?: (pointId: string, lat: number, lng: number, googleMapsUrl: string) => void;
  onSelectPoint?: (pointId: string) => void;
  actionLabel?: string;
}

export const GoogleLocationsOverviewMap: React.FC<GoogleLocationsOverviewMapProps> = ({
  points,
  heightClass = 'h-[280px] sm:h-[320px]',
  emptyText = 'Belum ada data yang memiliki titik koordinat GPS.',
  onMarkerDragEnd,
  onSelectPoint,
  actionLabel = 'Buka Detail',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const prevPointsKeyRef = useRef<string>('');
  const onMarkerDragEndRef = useRef(onMarkerDragEnd);

  useEffect(() => {
    onMarkerDragEndRef.current = onMarkerDragEnd;
  }, [onMarkerDragEnd]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapType, setMapType] = useState<'roadmap' | 'hybrid'>('roadmap');

  const selectedPoint = useMemo(
    () => points.find((p) => p.id === selectedId) || null,
    [points, selectedId]
  );

  // Initialize Leaflet overview map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [SOLO_DEFAULT_CENTER.lat, SOLO_DEFAULT_CENTER.lng],
      zoom: 12,
      zoomControl: true,
    });

    const layer = L.tileLayer(OSM_TILE_URL, {
      attribution: OSM_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current = layer;

    const group = L.layerGroup().addTo(map);
    markersLayerRef.current = group;

    map.on('click', () => setSelectedId(null));
    mapRef.current = map;

    let disposed = false;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!disposed && mapRef.current === map) {
              safeInvalidateSize(map);
            }
          })
        : null;
    if (resizeObserver && containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }
    const t = window.setTimeout(() => {
      if (!disposed && mapRef.current === map) safeInvalidateSize(map);
    }, 150);

    return () => {
      disposed = true;
      window.clearTimeout(t);
      resizeObserver?.disconnect();
      try {
        map.remove();
      } catch {
        // Ignore cleanup errors
      }
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Switch map tile layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(
      mapType === 'hybrid' ? SATELLITE_TILE_URL : OSM_TILE_URL,
      {
        attribution: mapType === 'hybrid' ? SATELLITE_ATTRIBUTION : OSM_ATTRIBUTION,
        maxZoom: 19,
      }
    ).addTo(map);
  }, [mapType]);

  // Render markers & fit bounds
  useEffect(() => {
    const map = mapRef.current;
    const group = markersLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const pt of points) {
      const isSelected = pt.id === selectedId;
      const marker = L.marker([pt.lat, pt.lng], {
        draggable: Boolean(onMarkerDragEndRef.current),
        icon: createPinIcon(isSelected ? 'selected' : 'primary'),
        title: pt.title,
      });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        setSelectedId(pt.id);
      });

      if (onMarkerDragEndRef.current) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          onMarkerDragEndRef.current?.(
            pt.id,
            pos.lat,
            pos.lng,
            buildGoogleMapsUrl(pos.lat, pos.lng)
          );
        });
      }

      marker.addTo(group);
    }

    if (selectedId && !points.some((p) => p.id === selectedId)) {
      setSelectedId(null);
    }

    const key = points
      .map((p) => `${p.id}:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
      .sort()
      .join('|');
    if (prevPointsKeyRef.current !== key) {
      prevPointsKeyRef.current = key;
      if (points.length === 1) {
        map.setView([points[0].lat, points[0].lng], 15);
      } else if (points.length > 1) {
        const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      } else {
        map.setView([SOLO_DEFAULT_CENTER.lat, SOLO_DEFAULT_CENTER.lng], 12);
      }
    }
  }, [points, selectedId]);

  return (
    <div className="space-y-2.5">
      <div
        className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-sky-400/30 bg-[#091226]`}
      >
        <div ref={containerRef} className="w-full h-full z-0" />

        {/* Map Type Switch */}
        <div className="absolute top-2.5 right-2.5 z-[400]">
          <button
            type="button"
            onClick={() => setMapType((prev) => (prev === 'roadmap' ? 'hybrid' : 'roadmap'))}
            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0B152C]/92 backdrop-blur border border-sky-400/30 shadow-sm text-[11px] font-semibold text-sky-100 hover:bg-[#13254A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-cyan-300" />
            {mapType === 'roadmap' ? 'Satelit' : 'Peta OSM'}
          </button>
        </div>

        {/* Selected Point Info Card Overlay */}
        {selectedPoint && (
          <div className="absolute bottom-7 left-2.5 right-2.5 sm:right-auto sm:max-w-[300px] z-[500] bg-[#0B152C]/96 backdrop-blur rounded-xl border border-sky-400/30 shadow-2xl p-3 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  {selectedPoint.title}
                </div>
                {selectedPoint.subtitle && (
                  <div className="text-[11px] text-slate-400 truncate">
                    {selectedPoint.subtitle}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Tutup info pin"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {selectedPoint.address && (
              <div className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                {selectedPoint.address}
              </div>
            )}
            <div className="text-[10px] font-mono tabular-nums text-cyan-200">
              {selectedPoint.lat.toFixed(6)}, {selectedPoint.lng.toFixed(6)}
            </div>
            <div className="pt-1 flex flex-wrap items-center gap-2">
              {onSelectPoint && (
                <button
                  type="button"
                  onClick={() => onSelectPoint(selectedPoint.id)}
                  className="px-2.5 py-1 rounded-md bg-sky-600 text-white text-[11px] font-semibold hover:bg-sky-500 cursor-pointer"
                >
                  {actionLabel}
                </button>
              )}
              <a
                href={buildGoogleMapsUrl(selectedPoint.lat, selectedPoint.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300 hover:underline"
              >
                Buka OSM
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        )}
      </div>

      {points.length === 0 ? (
        <p className="text-xs text-slate-400">{emptyText}</p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>
            Menampilkan <strong className="text-white">{points.length}</strong> titik lokasi pada OpenStreetMap.
            {onMarkerDragEnd ? ' Geser pin untuk memperbarui koordinat.' : ''}
          </span>
        </div>
      )}
    </div>
  );
};
