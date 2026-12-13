import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi di server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ktpFieldSchema = {
  type: Type.OBJECT,
  properties: {
    value: { type: Type.STRING },
    confidence: {
      type: Type.INTEGER,
      description: 'Skor akurasi 0-100',
    },
  },
  required: ['value', 'confidence'],
};

const ktpResponseSchema = {
  type: Type.OBJECT,
  properties: {
    isValidKtp: { type: Type.BOOLEAN },
    nik: ktpFieldSchema,
    nama: ktpFieldSchema,
    tempatLahir: ktpFieldSchema,
    tanggalLahir: ktpFieldSchema,
    jenisKelamin: ktpFieldSchema,
    alamat: ktpFieldSchema,
    rtRw: ktpFieldSchema,
    kelurahanDesa: ktpFieldSchema,
    kecamatan: ktpFieldSchema,
    kabupatenKota: ktpFieldSchema,
    provinsi: ktpFieldSchema,
    agama: ktpFieldSchema,
    statusPerkawinan: ktpFieldSchema,
    pekerjaan: ktpFieldSchema,
    kewarganegaraan: ktpFieldSchema,
    berlakuHingga: ktpFieldSchema,
  },
  required: [
    'isValidKtp',
    'nik',
    'nama',
    'tempatLahir',
    'tanggalLahir',
    'jenisKelamin',
    'alamat',
    'rtRw',
    'kelurahanDesa',
    'kecamatan',
    'kabupatenKota',
    'provinsi',
    'agama',
    'statusPerkawinan',
    'pekerjaan',
    'kewarganegaraan',
    'berlakuHingga',
  ],
};

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Waktu tunggu habis (${Math.round(ms / 1000)} dtk) pada ${label}.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function parseJsonSafely(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}');
}

function normalizeGeminiOcrError(error: unknown): {
  httpStatus: number;
  retryable: boolean;
  userMessage: string;
  logMessage: string;
} {
  const rawMessage = error instanceof Error ? error.message : String(error ?? 'Gagal memproses OCR KTP.');
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
  };

  let extractedCode =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.statusCode === 'number'
        ? errObj.statusCode
        : typeof errObj.code === 'number'
          ? errObj.code
          : undefined;
  let extractedStatus = '';
  let extractedMsg = rawMessage;

  const jsonStart = rawMessage.indexOf('{');
  const jsonEnd = rawMessage.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart, jsonEnd + 1)) as {
        error?: { code?: unknown; status?: unknown; message?: unknown };
      };
      if (parsed?.error) {
        if (typeof parsed.error.code === 'number') extractedCode = parsed.error.code;
        if (typeof parsed.error.status === 'string') extractedStatus = parsed.error.status;
        if (typeof parsed.error.message === 'string') extractedMsg = parsed.error.message;
      }
    } catch {
      // Ignore malformed JSON inside error message
    }
  }

  const combined = `${extractedCode ?? ''} ${extractedStatus} ${extractedMsg} ${rawMessage}`.toLowerCase();

  if (rawMessage.includes('GEMINI_API_KEY belum dikonfigurasi')) {
    return {
      httpStatus: 503,
      retryable: false,
      userMessage: 'Layanan pemindaian AI belum dikonfigurasi di server. Silakan isi biodata pelanggan secara manual.',
      logMessage: rawMessage,
    };
  }

  if (rawMessage.includes('Waktu tunggu habis') || combined.includes('timeout') || combined.includes('etimedout')) {
    return {
      httpStatus: 504,
      retryable: true,
      userMessage: 'Server AI sedang sibuk. Silakan coba beberapa saat lagi.',
      logMessage: rawMessage,
    };
  }

  if (
    extractedCode === 503 ||
    extractedCode === 502 ||
    extractedCode === 504 ||
    extractedCode === 408 ||
    extractedStatus === 'UNAVAILABLE' ||
    combined.includes('503') ||
    combined.includes('502') ||
    combined.includes('504') ||
    combined.includes('service unavailable') ||
    combined.includes('high demand') ||
    combined.includes('overloaded') ||
    combined.includes('econnreset') ||
    combined.includes('fetch failed')
  ) {
    const httpStatus = extractedCode === 502 || extractedCode === 504 ? extractedCode : 503;
    return {
      httpStatus,
      retryable: true,
      userMessage: 'Server AI sedang sibuk. Silakan coba beberapa saat lagi.',
      logMessage: rawMessage,
    };
  }

  if (
    extractedCode === 429 ||
    extractedStatus === 'RESOURCE_EXHAUSTED' ||
    combined.includes('resource_exhausted') ||
    combined.includes('too many requests') ||
    combined.includes('quota')
  ) {
    return {
      httpStatus: 429,
      retryable: true,
      userMessage: 'Server AI sedang sibuk. Silakan coba beberapa saat lagi.',
      logMessage: rawMessage,
    };
  }

  if (
    extractedCode === 400 &&
    (combined.includes('api_key_invalid') || combined.includes('api key not valid'))
  ) {
    return {
      httpStatus: 400,
      retryable: false,
      userMessage: 'Konfigurasi kunci API Gemini belum valid. Silakan isi biodata pelanggan secara manual.',
      logMessage: rawMessage,
    };
  }

  if (extractedCode === 403 || extractedStatus === 'PERMISSION_DENIED') {
    return {
      httpStatus: 403,
      retryable: false,
      userMessage: 'Akses layanan AI sedang dibatasi oleh server. Silakan isi biodata pelanggan secara manual.',
      logMessage: rawMessage,
    };
  }

  if (extractedCode === 404 || extractedStatus === 'NOT_FOUND' || error instanceof SyntaxError) {
    return {
      httpStatus: 503,
      retryable: true,
      userMessage: 'Server AI sedang sibuk. Silakan coba beberapa saat lagi.',
      logMessage: rawMessage,
    };
  }

  return {
    httpStatus: 500,
    retryable: true,
    userMessage: 'Server AI sedang sibuk. Silakan coba beberapa saat lagi.',
    logMessage: rawMessage,
  };
}

const OSM_USER_AGENT = 'SEWAinAjaFreezerSOC/1.0 (https://openstreetmap.org)';
const GEOCODE_CACHE_TTL_MS = 10 * 60 * 1000;
const geocodeCache = new Map<string, { expiresAt: number; payload: unknown }>();

function getCachedGeocode(key: string): unknown | null {
  const hit = geocodeCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    geocodeCache.delete(key);
    return null;
  }
  return hit.payload;
}

function setCachedGeocode(key: string, payload: unknown): void {
  if (geocodeCache.size > 400) {
    const firstKey = geocodeCache.keys().next().value;
    if (firstKey) geocodeCache.delete(firstKey);
  }
  geocodeCache.set(key, { expiresAt: Date.now() + GEOCODE_CACHE_TTL_MS, payload });
}

interface OsmGeocodeItem {
  lat: number;
  lng: number;
  formattedAddress: string;
  mainText: string;
  secondaryText: string;
  placeId: string;
}

function formatPhotonFeature(feature: {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number | string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
}): OsmGeocodeItem | null {
  const coords = feature.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const p = feature.properties || {};
  const streetLine = [p.street, p.housenumber].filter(Boolean).join(' ').trim();
  const primary = (p.name || streetLine || p.suburb || p.district || p.city || '').trim();
  const parts = [
    p.name,
    streetLine && streetLine !== p.name ? streetLine : '',
    p.suburb,
    p.district && p.district !== p.suburb ? p.district : '',
    p.city || p.county,
    p.state,
    p.postcode,
    p.country,
  ].filter((x): x is string => Boolean(x && x.trim()));
  const formattedAddress = parts.join(', ');
  if (!formattedAddress) return null;
  const secondaryText = parts.slice(1).join(', ');
  return {
    lat,
    lng,
    formattedAddress,
    mainText: primary || formattedAddress,
    secondaryText,
    placeId: p.osm_id ? `osm-${p.osm_id}` : `photon-${lat.toFixed(5)}-${lng.toFixed(5)}`,
  };
}

async function searchOsmAddress(query: string, limit = 5): Promise<OsmGeocodeItem[]> {
  // 1. Primary: OpenStreetMap Nominatim (biased to Solo Raya / Indonesia)
  try {
    const params = new URLSearchParams({
      q: query,
      format: 'jsonv2',
      addressdetails: '1',
      limit: String(limit),
      countrycodes: 'id',
      viewbox: '110.45,-7.85,111.15,-7.25',
      'accept-language': 'id,en',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const rows = (await res.json().catch(() => [])) as Array<{
        place_id?: number | string;
        lat?: string;
        lon?: string;
        name?: string;
        display_name?: string;
      }>;
      const mapped: OsmGeocodeItem[] = [];
      for (const r of rows) {
        const lat = Number(r.lat);
        const lng = Number(r.lon);
        const display = (r.display_name || '').trim();
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !display) continue;
        const segments = display.split(',').map((s) => s.trim()).filter(Boolean);
        const mainText = (r.name || segments[0] || display).trim();
        const secondaryText = segments.slice(1).join(', ');
        mapped.push({
          lat,
          lng,
          formattedAddress: display,
          mainText,
          secondaryText,
          placeId: r.place_id ? `nom-${r.place_id}` : `nom-${lat.toFixed(5)}-${lng.toFixed(5)}`,
        });
      }
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Fall through to Photon OSM fallback
  }

  // 2. Fallback: Photon (OpenStreetMap data) biased near Solo Raya
  try {
    const photonParams = new URLSearchParams({
      q: query,
      limit: String(limit),
      lat: '-7.5666',
      lon: '110.8167',
    });
    const res = await fetch(`https://photon.komoot.io/api/?${photonParams.toString()}`, {
      headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        features?: Array<Parameters<typeof formatPhotonFeature>[0]>;
      };
      return (data.features || [])
        .map(formatPhotonFeature)
        .filter((x): x is OsmGeocodeItem => x !== null);
    }
  } catch {
    // Ignore fallback failure
  }
  return [];
}

async function reverseOsmLatLng(lat: number, lng: number): Promise<OsmGeocodeItem | null> {
  // 1. Primary: OpenStreetMap Nominatim reverse
  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
      format: 'jsonv2',
      addressdetails: '1',
      zoom: '18',
      'accept-language': 'id,en',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        place_id?: number | string;
        display_name?: string;
        name?: string;
        error?: string;
      };
      const display = (data.display_name || '').trim();
      if (display && !data.error) {
        const segments = display.split(',').map((s) => s.trim()).filter(Boolean);
        return {
          lat,
          lng,
          formattedAddress: display,
          mainText: (data.name || segments[0] || display).trim(),
          secondaryText: segments.slice(1).join(', '),
          placeId: data.place_id ? `nom-${data.place_id}` : `nom-${lat.toFixed(5)}-${lng.toFixed(5)}`,
        };
      }
    }
  } catch {
    // Fall through to Photon reverse fallback
  }

  // 2. Fallback: Photon reverse (OpenStreetMap data)
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`,
      {
        headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as {
        features?: Array<Parameters<typeof formatPhotonFeature>[0]>;
      };
      const first = data.features?.[0] ? formatPhotonFeature(data.features[0]) : null;
      if (first) {
        return { ...first, lat, lng };
      }
    }
  } catch {
    // Ignore fallback failure
  }
  return null;
}

function parseValidLatLng(raw: string): { lat: number; lng: number } | null {
  const match = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      service: 'sewain-aja-freezer-soc',
      mapsProvider: 'openstreetmap-leaflet',
      mapsConfigured: true,
    });
  });

  app.get('/api/maps-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      provider: 'openstreetmap-leaflet',
      configured: true,
    });
  });

  // Free OpenStreetMap Nominatim + Photon geocoding, reverse geocoding & autocomplete proxy
  app.get('/api/geocode', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const suggest = typeof req.query.suggest === 'string' ? req.query.suggest.trim() : '';
      const address = typeof req.query.address === 'string' ? req.query.address.trim() : '';
      const rawLatLng = typeof req.query.latlng === 'string' ? req.query.latlng.trim() : '';

      if (!suggest && !address && !rawLatLng) {
        res.status(400).json({ error: 'Parameter suggest, address, atau latlng wajib diisi.' });
        return;
      }

      if (suggest) {
        if (suggest.length > 300) {
          res.status(400).json({ error: 'Panjang parameter pencarian maksimal 300 karakter.' });
          return;
        }
        const cacheKey = `suggest:${suggest.toLowerCase()}`;
        const cached = getCachedGeocode(cacheKey);
        if (cached) {
          res.json(cached);
          return;
        }
        const suggestions = await searchOsmAddress(suggest, 5);
        const payload = { ok: true, suggestions };
        if (suggestions.length > 0) setCachedGeocode(cacheKey, payload);
        res.json(payload);
        return;
      }

      if (address) {
        if (address.length > 300) {
          res.status(400).json({ error: 'Panjang parameter alamat maksimal 300 karakter.' });
          return;
        }
        const cacheKey = `addr:${address.toLowerCase()}`;
        const cached = getCachedGeocode(cacheKey);
        if (cached) {
          res.json(cached);
          return;
        }
        const matches = await searchOsmAddress(address, 1);
        const top = matches[0] || null;
        const payload = top
          ? {
              ok: true,
              found: true,
              result: {
                lat: top.lat,
                lng: top.lng,
                formattedAddress: top.formattedAddress,
                placeId: top.placeId,
              },
            }
          : { ok: true, found: false, result: null };
        if (top) setCachedGeocode(cacheKey, payload);
        res.json(payload);
        return;
      }

      const parsed = parseValidLatLng(rawLatLng);
      if (!parsed) {
        res.status(400).json({ error: 'Format koordinat latlng tidak valid.' });
        return;
      }
      const cacheKey = `rev:${parsed.lat.toFixed(5)},${parsed.lng.toFixed(5)}`;
      const cached = getCachedGeocode(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
      const rev = await reverseOsmLatLng(parsed.lat, parsed.lng);
      const payload = rev
        ? {
            ok: true,
            found: true,
            result: {
              lat: parsed.lat,
              lng: parsed.lng,
              formattedAddress: rev.formattedAddress,
              placeId: rev.placeId,
            },
          }
        : { ok: true, found: false, result: null };
      if (rev) setCachedGeocode(cacheKey, payload);
      res.json(payload);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal menghubungi layanan Geocoding.';
      console.error('Geocode proxy error:', message);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ocr-ktp', async (req, res) => {
    const startedAt = Date.now();
    try {
      const ALLOWED_MIME_TYPES = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/heic',
        'image/heif',
      ]);
      const MAX_BASE64_LENGTH = 6 * 1024 * 1024;

      const { imageBase64, mimeType } = req.body ?? {};
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Gambar KTP tidak ditemukan.', retryable: false });
        return;
      }

      if (imageBase64.length > MAX_BASE64_LENGTH) {
        res.status(413).json({ error: 'Ukuran gambar KTP terlalu besar. Maksimal 6 MB.', retryable: false });
        return;
      }

      const cleanedBase64 = imageBase64.includes(',')
        ? imageBase64.split(',')[1].trim()
        : imageBase64.trim();
      if (!cleanedBase64) {
        res.status(400).json({ error: 'Data gambar KTP tidak valid.', retryable: false });
        return;
      }
      const safeMime =
        typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
          ? mimeType.toLowerCase()
          : 'image/jpeg';

      const ai = getGeminiClient();
      const ocrPrompt = [
        'Ekstrak data dari foto e-KTP Indonesia ini ke JSON terstruktur.',
        'Aturan:',
        '- NIK: 16 digit angka tanpa spasi.',
        '- tanggalLahir: format DD-MM-YYYY (misal 17-08-1990).',
        '- jenisKelamin: tepat "Laki-laki" atau "Perempuan".',
        '- rtRw: format "001/002".',
        '- confidence (0-100): >=85 jelas, 50-79 agak kabur, <50 tidak terbaca.',
        '- Jika bukan e-KTP atau field kosong, isi value "" dan confidence 0.',
      ].join('\n');

      const contents = [
        {
          role: 'user' as const,
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: cleanedBase64,
              },
            },
            { text: ocrPrompt },
          ],
        },
      ];

      let rawText = '';
      let usedModel = 'gemini-3.5-flash-lite';

      // Primary: ultra-fast gemini-3.5-flash-lite with MINIMAL thinking (2-4s typical)
      try {
        const fastResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents,
            config: {
              responseMimeType: 'application/json',
              responseSchema: ktpResponseSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
          14000,
          'OCR cepat'
        );
        rawText = (fastResp.text ?? '').trim();
      } catch (fastErr) {
        const primaryInfo = normalizeGeminiOcrError(fastErr);
        console.warn('Primary OCR (gemini-3.5-flash-lite) failed:', primaryInfo.logMessage);
        if (!primaryInfo.retryable) {
          throw fastErr;
        }
        usedModel = 'gemini-4-hydrogen';
        const fallbackResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              responseMimeType: 'application/json',
              responseSchema: ktpResponseSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          14000,
          'OCR cadangan'
        );
        rawText = (fallbackResp.text ?? '').trim();
      }

      const parsed = parseJsonSafely(rawText);
      res.json({
        success: true,
        model: usedModel,
        elapsedMs: Date.now() - startedAt,
        data: parsed,
      });
    } catch (error) {
      const info = normalizeGeminiOcrError(error);
      console.error('OCR KTP Error:', info.logMessage);
      res.status(info.httpStatus).json({
        error: info.userMessage,
        retryable: info.retryable,
        elapsedMs: Date.now() - startedAt,
      });
    }
  });

  // Non-generative AI Vision Segmentation fallback for Freezer / Showcase Background Removal
  // Returns strictly normalized polygon coordinates (0..1000) outlining the original freezer object
  // so the client masks exact original pixels into a transparent PNG without altering/regenerating the unit.
  app.post('/api/remove-bg-segment', async (req, res) => {
    const startedAt = Date.now();
    try {
      const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
      const MAX_BASE64_LENGTH = 6 * 1024 * 1024;
      const { imageBase64, mimeType } = req.body ?? {};

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Foto unit tidak ditemukan.', retryable: false });
        return;
      }
      if (imageBase64.length > MAX_BASE64_LENGTH) {
        res.status(413).json({ error: 'Ukuran foto terlalu besar. Maksimal 6 MB.', retryable: false });
        return;
      }

      const cleanedBase64 = imageBase64.includes(',')
        ? imageBase64.split(',')[1].trim()
        : imageBase64.trim();
      if (!cleanedBase64) {
        res.status(400).json({ error: 'Data gambar tidak valid.', retryable: false });
        return;
      }
      const safeMime =
        typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
          ? mimeType.toLowerCase()
          : 'image/jpeg';

      const ai = getGeminiClient();
      const segSchema = {
        type: Type.OBJECT,
        properties: {
          found: { type: Type.BOOLEAN },
          objectLabel: { type: Type.STRING },
          confidence: { type: Type.INTEGER },
          box: {
            type: Type.OBJECT,
            properties: {
              ymin: { type: Type.INTEGER },
              xmin: { type: Type.INTEGER },
              ymax: { type: Type.INTEGER },
              xmax: { type: Type.INTEGER },
            },
            required: ['ymin', 'xmin', 'ymax', 'xmax'],
          },
          polygon: {
            type: Type.ARRAY,
            description: 'Ordered clockwise exterior contour vertices [x, y] normalized 0..1000 tightly tracing the freezer/showcase including lid, handles, glass door, body, and wheels.',
            items: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
          },
        },
        required: ['found', 'objectLabel', 'confidence', 'box', 'polygon'],
      };

      const prompt = [
        'Detect the primary commercial freezer, chest freezer, upright freezer, or glass-door beverage showcase in this photo.',
        'Return a tight, high-precision clockwise polygon contour (24 to 48 vertices) in normalized 0..1000 coordinates [x, y] where x=0 is left, x=1000 is right, y=0 is top, y=1000 is bottom.',
        'Include every physical part of the unit: top lid/edges, side handles, doors, glass panels, body, bottom frame, and wheels/feet.',
        'Exclude floor, walls, background shelves, other furniture, and background clutter.',
        'If no freezer/appliance is visible, set found=false.',
      ].join('\n');

      const contents = [
        {
          role: 'user' as const,
          parts: [
            { inlineData: { mimeType: safeMime, data: cleanedBase64 } },
            { text: prompt },
          ],
        },
      ];

      let rawText = '';
      let usedModel = 'gemini-4-hydrogen';

      try {
        const primaryResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              responseMimeType: 'application/json',
              responseSchema: segSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          22000,
          'Segmentasi AI Freezer'
        );
        rawText = (primaryResp.text ?? '').trim();
      } catch (primaryErr) {
        const primaryInfo = normalizeGeminiOcrError(primaryErr);
        console.warn('Primary remove-bg-segment (gemini-4-hydrogen) failed:', primaryInfo.logMessage);
        if (!primaryInfo.retryable) {
          throw primaryErr;
        }
        usedModel = 'gemini-3.5-flash-lite';
        const fallbackResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents,
            config: {
              responseMimeType: 'application/json',
              responseSchema: segSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
          14000,
          'Segmentasi AI Freezer Cadangan'
        );
        rawText = (fallbackResp.text ?? '').trim();
      }

      const parsed = parseJsonSafely(rawText);
      res.json({
        success: true,
        model: usedModel,
        elapsedMs: Date.now() - startedAt,
        data: parsed,
      });
    } catch (error) {
      const info = normalizeGeminiOcrError(error);
      console.error('Remove-BG Segment Error:', info.logMessage);
      res.status(info.httpStatus).json({
        error: info.userMessage,
        retryable: info.retryable,
        elapsedMs: Date.now() - startedAt,
      });
    }
  });

  // Server-side AI KTP Signature Bounding Box Detection (for non-generative authentic ink extraction)
  app.post('/api/extract-ktp-signature', async (req, res) => {
    const startedAt = Date.now();
    try {
      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Foto KTP wajib dikirim untuk ekstraksi tanda tangan.' });
        return;
      }

      const cleanedBase64 = imageBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').trim();
      if (!cleanedBase64 || cleanedBase64.length > 8_000_000) {
        res.status(400).json({ error: 'Ukuran gambar KTP terlalu besar atau tidak valid.' });
        return;
      }

      const safeMime =
        typeof mimeType === 'string' && /^image\/(jpeg|jpg|png|webp)$/i.test(mimeType)
          ? mimeType.toLowerCase() === 'image/jpg'
            ? 'image/jpeg'
            : mimeType.toLowerCase()
          : 'image/jpeg';

      const ai = getGeminiClient();
      const sigBoxSchema = {
        type: Type.OBJECT,
        properties: {
          found: { type: Type.BOOLEAN },
          confidence: { type: Type.INTEGER },
          box: {
            type: Type.OBJECT,
            properties: {
              ymin: { type: Type.INTEGER },
              xmin: { type: Type.INTEGER },
              ymax: { type: Type.INTEGER },
              xmax: { type: Type.INTEGER },
            },
            required: ['ymin', 'xmin', 'ymax', 'xmax'],
          },
        },
        required: ['found', 'confidence', 'box'],
      };

      const prompt = [
        'Locate ONLY the handwritten ink signature of the card holder on this Indonesian e-KTP (identity card) photo.',
        'On a standard horizontal Indonesian e-KTP, the handwritten signature is in the bottom-right area underneath the portrait photo and beneath the printed city/date lines (but detect its actual location even if the KTP is rotated or cropped).',
        'Return a tight bounding box in normalized 0..1000 coordinates: ymin (top), xmin (left), ymax (bottom), xmax (right).',
        'Include ALL strokes, loops, tails, flourishes, and dots of the handwritten signature with a small clean margin.',
        'STRICTLY EXCLUDE the portrait photo, the printed city/kabupaten name above the signature, the printed date (DD-MM-YYYY), printed card border lines, and printed data fields on the left.',
        'If there is no visible handwritten signature on the image, set found=false and confidence=0.',
      ].join('\n');

      const contents = [
        {
          role: 'user' as const,
          parts: [
            { inlineData: { mimeType: safeMime, data: cleanedBase64 } },
            { text: prompt },
          ],
        },
      ];

      let rawText = '';
      let usedModel = 'gemini-3.5-flash-lite';

      // Primary: ultra-fast gemini-3.5-flash-lite with MINIMAL thinking (1-3s typical for bounding box)
      try {
        const primaryResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents,
            config: {
              responseMimeType: 'application/json',
              responseSchema: sigBoxSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
          14000,
          'Deteksi TTD KTP AI'
        );
        rawText = (primaryResp.text ?? '').trim();
      } catch (primaryErr) {
        const primaryInfo = normalizeGeminiOcrError(primaryErr);
        console.warn('Primary extract-ktp-signature (gemini-3.5-flash-lite) failed:', primaryInfo.logMessage);
        if (!primaryInfo.retryable) {
          throw primaryErr;
        }
        usedModel = 'gemini-4-hydrogen';
        const fallbackResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              responseMimeType: 'application/json',
              responseSchema: sigBoxSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
          22000,
          'Deteksi TTD KTP AI Cadangan'
        );
        rawText = (fallbackResp.text ?? '').trim();
      }

      const parsed = parseJsonSafely(rawText);
      res.json({
        success: true,
        model: usedModel,
        elapsedMs: Date.now() - startedAt,
        data: parsed,
      });
    } catch (error) {
      const info = normalizeGeminiOcrError(error);
      console.error('Extract KTP Signature Error:', info.logMessage);
      res.status(info.httpStatus).json({
        error: info.userMessage,
        retryable: info.retryable,
        elapsedMs: Date.now() - startedAt,
      });
    }
  });

  app.get('/sw.js', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SEWAin Aja Freezer SOC server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
