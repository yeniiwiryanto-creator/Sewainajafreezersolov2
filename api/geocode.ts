import type { IncomingMessage, ServerResponse } from 'http';

interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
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
    const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      sendJson(res, 503, { error: 'Google Maps API key belum dikonfigurasi di server.' });
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const rawAddress = req.query?.address ?? parsedUrl.searchParams.get('address') ?? '';
    const rawLatLng = req.query?.latlng ?? parsedUrl.searchParams.get('latlng') ?? '';
    const address = String(Array.isArray(rawAddress) ? rawAddress[0] : rawAddress).trim();
    const latlng = String(Array.isArray(rawLatLng) ? rawLatLng[0] : rawLatLng).trim();

    if (!address && !latlng) {
      sendJson(res, 400, { error: 'Parameter address atau latlng wajib diisi.' });
      return;
    }

    const params = new URLSearchParams({
      key: apiKey,
      language: 'id',
      region: 'id',
    });
    if (address) {
      params.set('address', address);
    } else {
      params.set('latlng', latlng);
    }

    const response = await fetch(
      `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`
    );
    const data = (await response.json()) as {
      status?: string;
      error_message?: string;
      results?: Array<{
        formatted_address?: string;
        place_id?: string;
        geometry?: { location?: { lat?: number; lng?: number } };
      }>;
    };

    if (data.status === 'OVER_QUERY_LIMIT' || data.status === 'OVER_DAILY_LIMIT' || response.status === 429) {
      sendJson(res, 429, {
        error: { status: 'RESOURCE_EXHAUSTED', message: data.error_message || 'Kuota Google Maps Geocoding terlampaui.' },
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
      const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
        },
        body: JSON.stringify({
          textQuery: address,
          languageCode: 'id',
          regionCode: 'ID',
          maxResultCount: 1,
        }),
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
    }

    sendJson(res, 502, {
      error: data.error_message || `Geocoding gagal (${data.status || 'UNKNOWN'}).`,
      status: data.status || 'UNKNOWN',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal menghubungi layanan Geocoding.';
    sendJson(res, 500, { error: message });
  }
}
