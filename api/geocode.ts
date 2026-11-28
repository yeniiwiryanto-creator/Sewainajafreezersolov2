import type { IncomingMessage, ServerResponse } from 'http';

interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
}

const OSM_USER_AGENT = 'SEWAinAjaFreezerSOC/1.0 (https://openstreetmap.org)';

interface OsmGeocodeItem {
  lat: number;
  lng: number;
  formattedAddress: string;
  mainText: string;
  secondaryText: string;
  placeId: string;
}

function sendJson(res: VercelResponse, statusCode: number, body: unknown) {
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(statusCode);
    res.json(body);
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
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

function getQueryParam(req: VercelRequest, name: string): string {
  const fromObj = req.query?.[name];
  if (typeof fromObj === 'string') return fromObj.trim();
  if (Array.isArray(fromObj) && typeof fromObj[0] === 'string') return fromObj[0].trim();
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return (parsed.searchParams.get(name) || '').trim();
    } catch {
      return '';
    }
  }
  return '';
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
  return {
    lat,
    lng,
    formattedAddress,
    mainText: primary || formattedAddress,
    secondaryText: parts.slice(1).join(', '),
    placeId: p.osm_id ? `osm-${p.osm_id}` : `photon-${lat.toFixed(5)}-${lng.toFixed(5)}`,
  };
}

async function searchOsmAddress(query: string, limit = 5): Promise<OsmGeocodeItem[]> {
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
      headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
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
        mapped.push({
          lat,
          lng,
          formattedAddress: display,
          mainText: (r.name || segments[0] || display).trim(),
          secondaryText: segments.slice(1).join(', '),
          placeId: r.place_id ? `nom-${r.place_id}` : `nom-${lat.toFixed(5)}-${lng.toFixed(5)}`,
        });
      }
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Fallback below
  }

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
    // Ignore
  }
  return [];
}

async function reverseOsmLatLng(lat: number, lng: number): Promise<OsmGeocodeItem | null> {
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
      headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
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
    // Fallback below
  }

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
      if (first) return { ...first, lat, lng };
    }
  } catch {
    // Ignore
  }
  return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  try {
    const suggest = getQueryParam(req, 'suggest');
    const address = getQueryParam(req, 'address');
    const rawLatLng = getQueryParam(req, 'latlng');

    if (!suggest && !address && !rawLatLng) {
      sendJson(res, 400, { error: 'Parameter suggest, address, atau latlng wajib diisi.' });
      return;
    }

    if (suggest) {
      if (suggest.length > 300) {
        sendJson(res, 400, { error: 'Panjang parameter pencarian maksimal 300 karakter.' });
        return;
      }
      const suggestions = await searchOsmAddress(suggest, 5);
      sendJson(res, 200, { ok: true, suggestions });
      return;
    }

    if (address) {
      if (address.length > 300) {
        sendJson(res, 400, { error: 'Panjang parameter alamat maksimal 300 karakter.' });
        return;
      }
      const matches = await searchOsmAddress(address, 1);
      const top = matches[0] || null;
      sendJson(
        res,
        200,
        top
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
          : { ok: true, found: false, result: null }
      );
      return;
    }

    const parsed = parseValidLatLng(rawLatLng);
    if (!parsed) {
      sendJson(res, 400, { error: 'Format koordinat latlng tidak valid.' });
      return;
    }
    const rev = await reverseOsmLatLng(parsed.lat, parsed.lng);
    sendJson(
      res,
      200,
      rev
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
        : { ok: true, found: false, result: null }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Gagal menghubungi layanan OpenStreetMap.';
    sendJson(res, 500, { error: msg });
  }
}
