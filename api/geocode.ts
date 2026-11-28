import type { IncomingMessage, ServerResponse } from 'http';

interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
}

function sanitizeEnvKey(raw?: string): string {
  const cleaned = (raw || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!cleaned || cleaned.length < 20) return '';
  if (/^(MY_|YOUR_|REPLACE_|CHANGE_ME|PLACEHOLDER)/i.test(cleaned)) return '';
  return cleaned;
}

function getServerMapsApiKeys(): string[] {
  const candidates = [
    process.env.GOOGLE_MAPS_SERVER_API_KEY,
    process.env.GOOGLE_MAPS_API_KEY,
    process.env.GOOGLE_MAPS_PLATFORM_API_KEY,
    process.env.GMP_API_KEY,
    process.env.GMAPS_API_KEY,
    process.env.MAPS_API_KEY,
    process.env.VITE_GOOGLE_MAPS_API_KEY,
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
  ];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const raw of candidates) {
    const key = sanitizeEnvKey(raw);
    if (key && !seen.has(key)) {
      seen.add(key);
      valid.push(key);
    }
  }
  return valid;
}

function parseValidLatLng(raw: string): string | null {
  const match = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return `${lat},${lng}`;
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  try {
    const apiKeys = getServerMapsApiKeys();
    if (apiKeys.length === 0) {
      sendJson(res, 503, {
        error:
          'Google Maps API key belum dikonfigurasi di server. Tambahkan GOOGLE_MAPS_API_KEY pada Environment Variables server.',
      });
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const rawAddress = req.query?.address ?? parsedUrl.searchParams.get('address') ?? '';
    const rawLatLng = req.query?.latlng ?? parsedUrl.searchParams.get('latlng') ?? '';
    const address = String(Array.isArray(rawAddress) ? rawAddress[0] : rawAddress).trim();
    const latlngInput = String(Array.isArray(rawLatLng) ? rawLatLng[0] : rawLatLng).trim();

    if (!address && !latlngInput) {
      sendJson(res, 400, { error: 'Parameter address atau latlng wajib diisi.' });
      return;
    }
    if (address.length > 300) {
      sendJson(res, 400, { error: 'Panjang parameter alamat maksimal 300 karakter.' });
      return;
    }

    let normalizedLatLng = '';
    if (!address) {
      const parsed = parseValidLatLng(latlngInput);
      if (!parsed) {
        sendJson(res, 400, { error: 'Format koordinat latlng tidak valid.' });
        return;
      }
      normalizedLatLng = parsed;
    }

    const refererHeader =
      (typeof req.headers.origin === 'string' && req.headers.origin) ||
      (typeof req.headers.referer === 'string' && req.headers.referer) ||
      process.env.APP_URL ||
      '';

    let lastStatus = 'UNKNOWN';
    let lastErrorMessage = '';

    for (const apiKey of apiKeys) {
      const params = new URLSearchParams({
        key: apiKey,
        language: 'id',
        region: 'id',
      });
      if (address) {
        params.set('address', address);
      } else {
        params.set('latlng', normalizedLatLng);
      }

      const response = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const data = (await response.json().catch(() => ({}))) as {
        status?: string;
        error_message?: string;
        results?: Array<{
          formatted_address?: string;
          place_id?: string;
          geometry?: { location?: { lat?: number; lng?: number } };
        }>;
      };

      if (
        data.status === 'OVER_QUERY_LIMIT' ||
        data.status === 'OVER_DAILY_LIMIT' ||
        response.status === 429
      ) {
        sendJson(res, 429, {
          error: {
            status: 'RESOURCE_EXHAUSTED',
            message: data.error_message || 'Kuota Google Maps Geocoding terlampaui.',
          },
        });
        return;
      }

      if (data.status === 'OK' && data.results?.length) {
        const top = data.results[0];
        const lat = top.geometry?.location?.lat;
        const lng = top.geometry?.location?.lng;
        if (typeof lat === 'number' && typeof lng === 'number') {
          sendJson(res, 200, {
            ok: true,
            found: true,
            result: {
              lat,
              lng,
              formattedAddress: top.formatted_address || '',
              placeId: top.place_id || '',
            },
          });
          return;
        }
      }

      if (data.status === 'ZERO_RESULTS') {
        sendJson(res, 200, { ok: true, found: false, result: null });
        return;
      }

      if (address) {
        const placesHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
        };
        if (refererHeader) {
          placesHeaders.Referer = refererHeader;
        }

        const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: placesHeaders,
          body: JSON.stringify({
            textQuery: address,
            languageCode: 'id',
            regionCode: 'ID',
            maxResultCount: 1,
          }),
          signal: AbortSignal.timeout(10000),
        });
        const placesData = (await placesRes.json().catch(() => ({}))) as {
          places?: Array<{
            id?: string;
            formattedAddress?: string;
            location?: { latitude?: number; longitude?: number };
          }>;
          error?: { status?: string; message?: string };
        };

        if (placesRes.status === 429 || placesData.error?.status === 'RESOURCE_EXHAUSTED') {
          sendJson(res, 429, {
            error: {
              status: 'RESOURCE_EXHAUSTED',
              message: placesData.error?.message || 'Kuota Google Maps Places terlampaui.',
            },
          });
          return;
        }

        const firstPlace = placesData.places?.[0];
        if (
          placesRes.ok &&
          typeof firstPlace?.location?.latitude === 'number' &&
          typeof firstPlace?.location?.longitude === 'number'
        ) {
          sendJson(res, 200, {
            ok: true,
            found: true,
            result: {
              lat: firstPlace.location.latitude,
              lng: firstPlace.location.longitude,
              formattedAddress: firstPlace.formattedAddress || address,
              placeId: firstPlace.id || '',
            },
          });
          return;
        }
      } else if (normalizedLatLng) {
        const [latNum, lngNum] = normalizedLatLng.split(',').map(Number);
        const placesHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
        };
        if (refererHeader) {
          placesHeaders.Referer = refererHeader;
        }

        for (const radius of [150, 600]) {
          const nearbyRes = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
            method: 'POST',
            headers: placesHeaders,
            body: JSON.stringify({
              locationRestriction: {
                circle: {
                  center: { latitude: latNum, longitude: lngNum },
                  radius,
                },
              },
              rankPreference: 'DISTANCE',
              languageCode: 'id',
              regionCode: 'ID',
              maxResultCount: 1,
            }),
            signal: AbortSignal.timeout(10000),
          });
          const nearbyData = (await nearbyRes.json().catch(() => ({}))) as {
            places?: Array<{
              id?: string;
              displayName?: { text?: string };
              formattedAddress?: string;
              location?: { latitude?: number; longitude?: number };
            }>;
            error?: { status?: string; message?: string };
          };

          if (nearbyRes.status === 429 || nearbyData.error?.status === 'RESOURCE_EXHAUSTED') {
            sendJson(res, 429, {
              error: {
                status: 'RESOURCE_EXHAUSTED',
                message: nearbyData.error?.message || 'Kuota Google Maps Places terlampaui.',
              },
            });
            return;
          }

          const nearest = nearbyData.places?.[0];
          if (nearbyRes.ok && nearest && (nearest.formattedAddress || nearest.displayName?.text)) {
            sendJson(res, 200, {
              ok: true,
              found: true,
              result: {
                lat: latNum,
                lng: lngNum,
                formattedAddress: nearest.formattedAddress || nearest.displayName?.text || '',
                placeId: nearest.id || '',
              },
            });
            return;
          }
        }
      }

      lastStatus = data.status || 'UNKNOWN';
      lastErrorMessage = data.error_message || '';
      if (data.status !== 'REQUEST_DENIED') {
        break;
      }
    }

    sendJson(res, 502, {
      error: lastErrorMessage || `Geocoding gagal (${lastStatus}).`,
      status: lastStatus,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menghubungi layanan Geocoding.';
    sendJson(res, 500, { error: message });
  }
}
