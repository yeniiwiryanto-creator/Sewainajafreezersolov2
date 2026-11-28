import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import {
  Crosshair,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Move,
  Navigation,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { buildGoogleMapsUrl } from '../utils/format';

export const SOLO_DEFAULT_CENTER = { lat: -7.5666, lng: 110.8167 };
const BUILD_TIME_MAPS_API_KEY = ((import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '') as string).trim();

let cachedRuntimeMapsKey: string | null =
  BUILD_TIME_MAPS_API_KEY.length >= 20 ? BUILD_TIME_MAPS_API_KEY : null;
let runtimeMapsKeyPromise: Promise<string> | null = null;

async function fetchMapsKeyOnce(): Promise<string> {
  try {
    const res = await fetch('/api/maps-config', { cache: 'no-store' });
    if (!res.ok) return '';
    const data = (await res.json().catch(() => ({}))) as { apiKey?: string };
    const key = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';
    return key.length >= 20 ? key : '';
  } catch {
    return '';
  }
}

async function fetchRuntimeMapsApiKey(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedRuntimeMapsKey) return cachedRuntimeMapsKey;
  if (!runtimeMapsKeyPromise || forceRefresh) {
    runtimeMapsKeyPromise = (async () => {
      const retryDelaysMs = [0, 500, 1200, 2200];
      for (let i = 0; i < retryDelaysMs.length; i += 1) {
        if (retryDelaysMs[i] > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[i]));
        }
        const key = await fetchMapsKeyOnce();
        if (key) {
          cachedRuntimeMapsKey = key;
          return key;
        }
      }
      return '';
    })().finally(() => {
      // Never lock a failed/empty fetch forever; allow subsequent retries
      if (!cachedRuntimeMapsKey) {
        runtimeMapsKeyPromise = null;
      }
    });
  }
  return runtimeMapsKeyPromise;
}

function useGoogleMapsApiKey(): { apiKey: string; loading: boolean; retry: () => void } {
  const [apiKey, setApiKey] = useState<string>(cachedRuntimeMapsKey ?? '');
  const [loading, setLoading] = useState<boolean>(!cachedRuntimeMapsKey);
  const [attempt, setAttempt] = useState<number>(0);

  useEffect(() => {
    if (cachedRuntimeMapsKey) {
      setApiKey(cachedRuntimeMapsKey);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchRuntimeMapsApiKey(attempt > 0).then((resolved) => {
      if (!active) return;
      setApiKey(resolved);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    cachedRuntimeMapsKey = null;
    runtimeMapsKeyPromise = null;
    setAttempt((prev) => prev + 1);
  }, []);

  return { apiKey, loading, retry };
}

function dispatchGmpQuotaExceeded() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function isValidCoord(lat?: number | null, lng?: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  );
}

export interface GeocodeProxyResult {
  lat: number;
  lng: number;
  formattedAddress: string;
  placeId?: string;
}

export async function geocodeAddressViaProxy(
  address: string,
  signal?: AbortSignal
): Promise<{ found: boolean; result: GeocodeProxyResult | null; error?: string }> {
  const clean = address.trim();
  if (clean.length < 4) return { found: false, result: null };

  const res = await fetch(`/api/geocode?address=${encodeURIComponent(clean)}`, { signal });
  if (res.status === 429) {
    dispatchGmpQuotaExceeded();
    return { found: false, result: null, error: 'Kuota Google Maps Geocoding terlampaui.' };
  }
  const payload = (await res.json().catch(() => ({}))) as {
    found?: boolean;
    result?: GeocodeProxyResult | null;
    error?: string | { status?: string; message?: string };
  };
  if (
    typeof payload.error === 'object' &&
    payload.error?.status === 'RESOURCE_EXHAUSTED'
  ) {
    dispatchGmpQuotaExceeded();
    return { found: false, result: null, error: payload.error.message || 'Kuota Google Maps terlampaui.' };
  }
  if (!res.ok) {
    const msg = typeof payload.error === 'string' ? payload.error : 'Gagal mencari koordinat alamat.';
    return { found: false, result: null, error: msg };
  }
  return { found: Boolean(payload.found && payload.result), result: payload.result || null };
}

export async function reverseGeocodeViaProxy(
  lat: number,
  lng: number
): Promise<string | null> {
  try {
    const res = await fetch(`/api/geocode?latlng=${encodeURIComponent(`${lat},${lng}`)}`);
    if (res.status === 429) {
      dispatchGmpQuotaExceeded();
      return null;
    }
    const payload = (await res.json().catch(() => ({}))) as {
      found?: boolean;
      result?: GeocodeProxyResult | null;
      error?: string | { status?: string };
    };
    if (typeof payload.error === 'object' && payload.error?.status === 'RESOURCE_EXHAUSTED') {
      dispatchGmpQuotaExceeded();
      return null;
    }
    return payload.found && payload.result?.formattedAddress ? payload.result.formattedAddress : null;
  } catch {
    return null;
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

interface InnerMapProps extends GoogleMapPickerProps {
  center: { lat: number; lng: number };
  hasPin: boolean;
}

const MapCameraSync: React.FC<{
  lat?: number | null;
  lng?: number | null;
  skipNextPanRef: React.MutableRefObject<boolean>;
  recenterSignal: number;
}> = ({ lat, lng, skipNextPanRef, recenterSignal }) => {
  const map = useMap();
  const lastCoordsRef = useRef<string>('');
  const lastSignalRef = useRef<number>(0);

  useEffect(() => {
    if (!map || !isValidCoord(lat, lng)) return;
    const key = `${(lat as number).toFixed(6)},${(lng as number).toFixed(6)}`;
    const signalTriggered = recenterSignal !== lastSignalRef.current;

    if (!signalTriggered && lastCoordsRef.current === key) return;
    lastCoordsRef.current = key;
    lastSignalRef.current = recenterSignal;

    if (!signalTriggered && skipNextPanRef.current) {
      skipNextPanRef.current = false;
      return;
    }

    map.panTo({ lat: lat as number, lng: lng as number });
    const z = map.getZoom();
    if (typeof z === 'number' && z < 16) {
      map.setZoom(17);
    }
  }, [map, lat, lng, skipNextPanRef, recenterSignal]);

  return null;
};

interface PlacePredictionLike {
  placeId?: string;
  text?: { text?: string };
  mainText?: { text?: string };
  secondaryText?: { text?: string };
  toPlace: () => {
    location?: { lat: () => number; lng: () => number } | null;
    formattedAddress?: string | null;
    displayName?: string | null;
    fetchFields: (opts: { fields: string[] }) => Promise<unknown>;
  };
}

interface AutocompleteSuggestionLike {
  placePrediction?: PlacePredictionLike | null;
}

interface PlacesLibraryLike {
  AutocompleteSessionToken: new () => unknown;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (req: {
      input: string;
      sessionToken?: unknown;
      includedRegionCodes?: string[];
      locationBias?: { center: { lat: number; lng: number }; radius: number };
    }) => Promise<{ suggestions?: AutocompleteSuggestionLike[] }>;
  };
}

const PlacesAddressSearch: React.FC<{
  value: string;
  placeholder: string;
  externalSyncSignal?: number;
  onInputChange: (val: string) => void;
  onPlacePicked: (res: { lat: number; lng: number; formattedAddress: string }) => void;
}> = ({ value, placeholder, externalSyncSignal = 0, onInputChange, onPlacePicked }) => {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibraryLike | null;
  const sessionTokenRef = useRef<unknown>(null);
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionLike[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const skipNextFetchRef = useRef(false);
  const userTypedRef = useRef(false);

  useEffect(() => {
    if (externalSyncSignal > 0) {
      userTypedRef.current = false;
      skipNextFetchRef.current = true;
      setOpen(false);
      setSuggestions([]);
    }
  }, [externalSyncSignal]);

  useEffect(() => {
    if (!placesLib) return;
    if (!userTypedRef.current) return;
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const trimmed = value.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setOpen(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        const response = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['id'],
          locationBias: {
            center: SOLO_DEFAULT_CENTER,
            radius: 50000,
          },
        });
        const list = response?.suggestions || [];
        setSuggestions(list);
        setOpen(list.length > 0);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('Quota') ||
          msg.includes('429')
        ) {
          dispatchGmpQuotaExceeded();
        }
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [placesLib, value]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: AutocompleteSuggestionLike) => {
      if (!suggestion.placePrediction) return;
      try {
        setLoading(true);
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['location', 'formattedAddress', 'displayName'],
        });
        const loc = place.location;
        const formatted =
          place.formattedAddress ||
          suggestion.placePrediction.text?.text ||
          place.displayName ||
          value;

        skipNextFetchRef.current = true;
        userTypedRef.current = false;
        onInputChange(formatted);
        setOpen(false);
        setSuggestions([]);
        sessionTokenRef.current = null;

        if (loc) {
          onPlacePicked({
            lat: loc.lat(),
            lng: loc.lng(),
            formattedAddress: formatted,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('Quota') ||
          msg.includes('429')
        ) {
          dispatchGmpQuotaExceeded();
        }
      } finally {
        setLoading(false);
      }
    },
    [onInputChange, onPlacePicked, value]
  );

  return (
    <div className="relative">
      <div className="relative">
        <Search className="w-4 h-4 text-[#0284C7] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={value}
          onChange={(e) => {
            userTypedRef.current = true;
            onInputChange(e.target.value);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full min-h-[44px] pl-9 pr-10 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-[#0284C7]"
        />
        {loading ? (
          <Loader2 className="w-4 h-4 text-[#0284C7] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
        ) : value ? (
          <button
            type="button"
            onClick={() => {
              userTypedRef.current = false;
              onInputChange('');
              setSuggestions([]);
              setOpen(false);
            }}
            aria-label="Hapus pencarian alamat"
            className="p-1 text-slate-400 hover:text-slate-600 absolute right-2 top-1/2 -translate-y-1/2"
          >
            <X className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {open && suggestions.length > 0 && (
        <ul className="absolute left-0 right-0 top-full mt-1 z-30 bg-white rounded-xl border border-slate-200 shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100">
          {suggestions.map((s, idx) => {
            const mainText = s.placePrediction?.mainText?.text || s.placePrediction?.text?.text || '';
            const secondaryText = s.placePrediction?.secondaryText?.text || '';
            return (
              <li key={s.placePrediction?.placeId || idx}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectSuggestion(s)}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-sky-50 flex items-start gap-2.5 transition-colors"
                >
                  <MapPin className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#172B4D] truncate">{mainText}</p>
                    {secondaryText && (
                      <p className="text-[11px] text-slate-500 truncate">{secondaryText}</p>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

const InnerInteractiveMap: React.FC<InnerMapProps> = ({
  lat,
  lng,
  addressText = '',
  showSearch = false,
  reverseGeocodeOnMove = false,
  searchPlaceholder = 'Cari alamat di Google Maps (contoh: Jl. Slamet Riyadi, Solo)...',
  helperText,
  heightClass = 'h-[240px] sm:h-[260px]',
  markerLabel,
  center,
  hasPin,
  onSelectLocation,
  onAddressInputChange,
}) => {
  const [gpsBusy, setGpsBusy] = useState(false);
  const [reverseGeoBusy, setReverseGeoBusy] = useState(false);
  const [mapType, setMapType] = useState<'roadmap' | 'hybrid'>('roadmap');
  const [isDragging, setIsDragging] = useState(false);
  const [liveDragPos, setLiveDragPos] = useState<{ lat: number; lng: number } | null>(null);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [externalSyncSignal, setExternalSyncSignal] = useState(0);
  const skipNextPanRef = useRef(false);
  const reverseGeoReqIdRef = useRef(0);

  const shouldReverseGeocode = showSearch || reverseGeocodeOnMove;
  const activeMarkerPosition = liveDragPos || center;

  const commitLocation = useCallback(
    async (nextLat: number, nextLng: number, source: 'map-click' | 'marker-drag') => {
      const mapsUrl = buildGoogleMapsUrl(nextLat, nextLng);
      skipNextPanRef.current = source === 'marker-drag';
      onSelectLocation({
        lat: nextLat,
        lng: nextLng,
        googleMapsUrl: mapsUrl,
        source,
      });

      if (shouldReverseGeocode) {
        const reqId = ++reverseGeoReqIdRef.current;
        setReverseGeoBusy(true);
        try {
          const rev = await reverseGeocodeViaProxy(nextLat, nextLng);
          if (reqId !== reverseGeoReqIdRef.current) return;
          if (rev) {
            skipNextPanRef.current = true;
            setExternalSyncSignal((n) => n + 1);
            onSelectLocation({
              lat: nextLat,
              lng: nextLng,
              googleMapsUrl: mapsUrl,
              formattedAddress: rev,
              source,
            });
          }
        } finally {
          if (reqId === reverseGeoReqIdRef.current) {
            setReverseGeoBusy(false);
          }
        }
      }
    },
    [onSelectLocation, shouldReverseGeocode]
  );

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const ll = ev.detail?.latLng;
      if (!ll) return;
      const nextLat = Number(ll.lat.toFixed(6));
      const nextLng = Number(ll.lng.toFixed(6));
      setLiveDragPos(null);
      void commitLocation(nextLat, nextLng, 'map-click');
    },
    [commitLocation]
  );

  const handleMarkerDrag = useCallback(
    (ev: { latLng?: { lat: () => number; lng: () => number } | null }) => {
      const pos = ev.latLng;
      if (!pos) return;
      setIsDragging(true);
      setLiveDragPos({
        lat: Number(pos.lat().toFixed(6)),
        lng: Number(pos.lng().toFixed(6)),
      });
    },
    []
  );

  const handleMarkerDragEnd = useCallback(
    (ev: { latLng?: { lat: () => number; lng: () => number } | null }) => {
      const pos = ev.latLng;
      setIsDragging(false);
      setLiveDragPos(null);
      if (!pos) return;
      const nextLat = Number(pos.lat().toFixed(6));
      const nextLng = Number(pos.lng().toFixed(6));
      void commitLocation(nextLat, nextLng, 'marker-drag');
    },
    [commitLocation]
  );

  const handleGpsButton = () => {
    if (!navigator.geolocation) return;
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        const mapsUrl = buildGoogleMapsUrl(nextLat, nextLng);
        let formattedAddress: string | undefined;
        if (shouldReverseGeocode) {
          formattedAddress = (await reverseGeocodeViaProxy(nextLat, nextLng)) || undefined;
        }
        skipNextPanRef.current = false;
        onSelectLocation({
          lat: nextLat,
          lng: nextLng,
          googleMapsUrl: mapsUrl,
          formattedAddress,
          source: 'gps',
        });
        setRecenterSignal((n) => n + 1);
        setGpsBusy(false);
      },
      () => setGpsBusy(false),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const displayedLat = liveDragPos ? liveDragPos.lat : hasPin ? (lat as number) : null;
  const displayedLng = liveDragPos ? liveDragPos.lng : hasPin ? (lng as number) : null;
  const mapsLink = isValidCoord(displayedLat, displayedLng)
    ? buildGoogleMapsUrl(displayedLat, displayedLng)
    : '';

  return (
    <div className="space-y-2.5">
      {showSearch && onAddressInputChange && (
        <PlacesAddressSearch
          value={addressText}
          placeholder={searchPlaceholder}
          externalSyncSignal={externalSyncSignal}
          onInputChange={onAddressInputChange}
          onPlacePicked={({ lat: pLat, lng: pLng, formattedAddress }) => {
            skipNextPanRef.current = false;
            onSelectLocation({
              lat: Number(pLat.toFixed(6)),
              lng: Number(pLng.toFixed(6)),
              googleMapsUrl: buildGoogleMapsUrl(pLat, pLng),
              formattedAddress,
              source: 'search',
            });
            setRecenterSignal((n) => n + 1);
          }}
        />
      )}

      {/* Explicit sized container prevents 0x0 map collapse (CF2) */}
      <div className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-slate-300 bg-slate-100`}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          mapTypeId={mapType}
          defaultCenter={center}
          defaultZoom={hasPin ? 16 : 13}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={false}
          onClick={handleMapClick}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          <MapCameraSync
            lat={lat}
            lng={lng}
            skipNextPanRef={skipNextPanRef}
            recenterSignal={recenterSignal}
          />
          <AdvancedMarker
            position={activeMarkerPosition}
            draggable
            onDrag={handleMarkerDrag}
            onDragEnd={handleMarkerDragEnd}
            title={markerLabel || 'Tahan dan geser pin ini untuk menentukan koordinat akurat'}
          >
            <Pin
              background={isDragging ? '#0EA5E9' : hasPin ? '#0284C7' : '#F59E0B'}
              borderColor="#0A2540"
              glyphColor="#FFFFFF"
              scale={isDragging ? 1.2 : 1.05}
            />
          </AdvancedMarker>
        </GoogleMap>

        {/* Top-left Map Layer Toggle & Drag Status */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto inline-flex rounded-lg bg-white/95 border border-slate-200 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setMapType('roadmap')}
              className={`min-h-[34px] px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                mapType === 'roadmap'
                  ? 'bg-[#0A2540] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Peta
            </button>
            <button
              type="button"
              onClick={() => setMapType('hybrid')}
              className={`min-h-[34px] px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                mapType === 'hybrid'
                  ? 'bg-[#0A2540] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3 h-3" />
              Satelit
            </button>
          </div>

          <div
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shadow-sm inline-flex items-center gap-1.5 ${
              isDragging || reverseGeoBusy
                ? 'bg-[#0284C7] text-white'
                : hasPin
                  ? 'bg-white/95 text-[#0A2540] border border-slate-200'
                  : 'bg-amber-50/95 text-amber-800 border border-amber-300'
            }`}
          >
            {reverseGeoBusy ? (
              <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
            ) : (
              <Move className="w-3 h-3 shrink-0" />
            )}
            {isDragging
              ? 'Geser ke titik tepat...'
              : reverseGeoBusy
                ? 'Memperbarui alamat...'
                : hasPin
                  ? 'Pin bisa digeser'
                  : 'Geser pin / klik peta'}
          </div>
        </div>

        {/* Bottom Map Actions */}
        <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={handleGpsButton}
              disabled={gpsBusy}
              className="min-h-[36px] px-3 rounded-lg bg-[#0A2540]/90 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow hover:bg-[#0284C7]"
            >
              {gpsBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
              GPS Saya
            </button>

            {hasPin && (
              <button
                type="button"
                onClick={() => setRecenterSignal((n) => n + 1)}
                title="Pusatkan peta ke pin"
                className="min-h-[36px] px-2.5 rounded-lg bg-white/95 border border-slate-200 text-[#0A2540] text-[11px] font-semibold inline-flex items-center gap-1 shadow hover:bg-slate-50"
              >
                <Navigation className="w-3 h-3 text-[#0284C7]" />
                Fokus Pin
              </button>
            )}
          </div>

          {mapsLink && (
            <a
              href={mapsLink}
              target="_blank"
              rel="noopener noreferrer"
              className="pointer-events-auto min-h-[36px] px-3 rounded-lg bg-white/95 border border-slate-200 text-[#0284C7] text-[11px] font-semibold inline-flex items-center gap-1 shadow hover:bg-sky-50"
            >
              Buka Maps
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          {helperText || 'Tahan & geser marker di peta atau klik lokasi tujuan untuk memilih koordinat secara akurat.'}
        </span>
        {isValidCoord(displayedLat, displayedLng) ? (
          <span className="font-mono text-[#0A2540] font-semibold">
            {(displayedLat as number).toFixed(6)}, {(displayedLng as number).toFixed(6)}
          </span>
        ) : (
          <span className="font-mono text-amber-700 font-semibold">
            Belum dipilih (geser pin kuning)
          </span>
        )}
      </div>
    </div>
  );
};

export const GoogleMapPicker: React.FC<GoogleMapPickerProps> = (props) => {
  const { apiKey, loading, retry } = useGoogleMapsApiKey();
  const hasPin = isValidCoord(props.lat, props.lng);
  const center = hasPin
    ? { lat: props.lat as number, lng: props.lng as number }
    : SOLO_DEFAULT_CENTER;

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 flex items-center gap-2">
        <Loader2 className="w-4 h-4 text-[#0284C7] animate-spin shrink-0" />
        <span>Memuat konfigurasi Google Maps dari server...</span>
      </div>
    );
  }

  if (!apiKey) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            Google Maps API Key belum dikonfigurasi di server (GOOGLE_MAPS_API_KEY).
          </p>
          <button
            type="button"
            onClick={retry}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Muat Ulang Peta
          </button>
        </div>
        {props.showSearch && props.onAddressInputChange && (
          <input
            type="text"
            value={props.addressText || ''}
            onChange={(e) => props.onAddressInputChange?.(e.target.value)}
            placeholder={props.searchPlaceholder || 'Masukkan alamat lokasi...'}
            className="w-full min-h-[42px] px-3 rounded-lg border border-amber-300 bg-white text-sm text-[#172B4D]"
          />
        )}
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} language="id" region="ID" libraries={['places', 'marker']}>
      <InnerInteractiveMap {...props} center={center} hasPin={hasPin} />
    </APIProvider>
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

const OverviewBoundsFitter: React.FC<{ points: OverviewMapPoint[] }> = ({ points }) => {
  const map = useMap();
  const prevKeyRef = useRef<string>('');

  useEffect(() => {
    if (!map || points.length === 0) return;
    const key = points.map((p) => p.id).sort().join('|');
    if (prevKeyRef.current === key) return;
    prevKeyRef.current = key;

    if (points.length === 1) {
      map.panTo({ lat: points[0].lat, lng: points[0].lng });
      map.setZoom(15);
      return;
    }

    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    points.forEach((p) => {
      if (p.lat > north) north = p.lat;
      if (p.lat < south) south = p.lat;
      if (p.lng > east) east = p.lng;
      if (p.lng < west) west = p.lng;
    });
    map.fitBounds({ north, south, east, west }, 40);
  }, [map, points]);

  return null;
};

export const GoogleLocationsOverviewMap: React.FC<GoogleLocationsOverviewMapProps> = ({
  points,
  heightClass = 'h-[280px] sm:h-[320px]',
  emptyText = 'Belum ada data yang memiliki titik koordinat GPS.',
  onMarkerDragEnd,
  onSelectPoint,
  actionLabel = 'Buka Detail',
}) => {
  const { apiKey, loading, retry } = useGoogleMapsApiKey();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapType, setMapType] = useState<'roadmap' | 'hybrid'>('roadmap');

  const selectedPoint = useMemo(
    () => points.find((p) => p.id === selectedId) || null,
    [points, selectedId]
  );

  const defaultCenter = useMemo(() => {
    if (points.length === 0) return SOLO_DEFAULT_CENTER;
    return { lat: points[0].lat, lng: points[0].lng };
  }, [points]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 flex items-center gap-2">
        <Loader2 className="w-4 h-4 text-[#0284C7] animate-spin shrink-0" />
        <span>Memuat konfigurasi Google Maps dari server...</span>
      </div>
    );
  }

  if (!apiKey) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          Google Maps API Key belum dikonfigurasi di server (GOOGLE_MAPS_API_KEY).
        </span>
        <button
          type="button"
          onClick={retry}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Muat Ulang Peta
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <APIProvider apiKey={apiKey} language="id" region="ID" libraries={['marker']}>
        <div className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-slate-300 bg-slate-100`}>
          <GoogleMap
            mapId="DEMO_MAP_ID"
            mapTypeId={mapType}
            defaultCenter={defaultCenter}
            defaultZoom={points.length > 0 ? 13 : 12}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={false}
            onClick={() => setSelectedId(null)}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            <OverviewBoundsFitter points={points} />
            {points.map((pt) => {
              const isSelected = pt.id === selectedId;
              return (
                <AdvancedMarker
                  key={pt.id}
                  position={{ lat: pt.lat, lng: pt.lng }}
                  draggable={Boolean(onMarkerDragEnd)}
                  onClick={() => setSelectedId(pt.id)}
                  onDragEnd={(ev: { latLng?: { lat: () => number; lng: () => number } | null }) => {
                    if (!onMarkerDragEnd || !ev.latLng) return;
                    const nextLat = Number(ev.latLng.lat().toFixed(6));
                    const nextLng = Number(ev.latLng.lng().toFixed(6));
                    onMarkerDragEnd(pt.id, nextLat, nextLng, buildGoogleMapsUrl(nextLat, nextLng));
                  }}
                  title={
                    onMarkerDragEnd
                      ? `${pt.title} — klik untuk detail atau geser pin untuk koreksi lokasi`
                      : pt.title
                  }
                >
                  <Pin
                    background={isSelected ? '#10B981' : '#0284C7'}
                    borderColor="#0A2540"
                    glyphColor="#FFFFFF"
                    scale={isSelected ? 1.2 : 1}
                  />
                </AdvancedMarker>
              );
            })}

            {selectedPoint && (
              <InfoWindow
                position={{ lat: selectedPoint.lat, lng: selectedPoint.lng }}
                onCloseClick={() => setSelectedId(null)}
                maxWidth={250}
              >
                <div className="p-1 space-y-1.5 text-xs text-[#172B4D]">
                  <p className="font-bold text-[#0A2540] leading-tight">{selectedPoint.title}</p>
                  {selectedPoint.subtitle && (
                    <p className="text-[11px] text-slate-600">{selectedPoint.subtitle}</p>
                  )}
                  {selectedPoint.address && (
                    <p className="text-[11px] text-slate-500 line-clamp-2">{selectedPoint.address}</p>
                  )}
                  <p className="text-[10px] font-mono text-slate-400">
                    {selectedPoint.lat.toFixed(6)}, {selectedPoint.lng.toFixed(6)}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    {onSelectPoint && (
                      <button
                        type="button"
                        onClick={() => onSelectPoint(selectedPoint.id)}
                        className="px-2.5 py-1 rounded-md bg-[#0284C7] text-white text-[11px] font-semibold"
                      >
                        {actionLabel}
                      </button>
                    )}
                    <a
                      href={buildGoogleMapsUrl(selectedPoint.lat, selectedPoint.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-[#0284C7] underline inline-flex items-center gap-0.5"
                    >
                      Maps
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>

          {/* Layer toggle */}
          <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
            <div className="pointer-events-auto inline-flex rounded-lg bg-white/95 border border-slate-200 shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setMapType('roadmap')}
                className={`min-h-[34px] px-2.5 text-[11px] font-semibold ${
                  mapType === 'roadmap' ? 'bg-[#0A2540] text-white' : 'text-slate-600'
                }`}
              >
                Peta
              </button>
              <button
                type="button"
                onClick={() => setMapType('hybrid')}
                className={`min-h-[34px] px-2.5 text-[11px] font-semibold inline-flex items-center gap-1 ${
                  mapType === 'hybrid' ? 'bg-[#0A2540] text-white' : 'text-slate-600'
                }`}
              >
                <Layers className="w-3 h-3" />
                Satelit
              </button>
            </div>

            {onMarkerDragEnd && points.length > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-white/95 border border-slate-200 text-[#0A2540] text-[11px] font-semibold shadow-sm inline-flex items-center gap-1">
                <Move className="w-3 h-3 text-[#0284C7]" />
                Geser pin untuk koreksi titik
              </span>
            )}
          </div>
        </div>
      </APIProvider>

      {points.length === 0 ? (
        <p className="text-xs text-slate-500">{emptyText}</p>
      ) : (
        <p className="text-[11px] text-slate-500">
          Menampilkan <strong className="text-[#0A2540]">{points.length}</strong> titik lokasi. Klik pin untuk info detail
          {onMarkerDragEnd ? ', atau tahan & geser pin langsung untuk memperbarui koordinat GPS.' : '.'}
        </p>
      )}
    </div>
  );
};
