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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sewain-aja-freezer-soc',
      mapsConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY),
    });
  });

  // Server-side proxy for Google Maps Geocoding REST API (avoids browser CORS trap)
  app.get('/api/geocode', async (req, res) => {
    try {
      const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        res.status(503).json({ error: 'Google Maps API key belum dikonfigurasi di server.' });
        return;
      }

      const address = typeof req.query.address === 'string' ? req.query.address.trim() : '';
      const latlng = typeof req.query.latlng === 'string' ? req.query.latlng.trim() : '';
      if (!address && !latlng) {
        res.status(400).json({ error: 'Parameter address atau latlng wajib diisi.' });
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
        res.status(429).json({
          error: { status: 'RESOURCE_EXHAUSTED', message: data.error_message || 'Kuota Google Maps Geocoding terlampaui.' },
        });
        return;
      }

      if (data.status === 'OK' && data.results?.length) {
        const top = data.results[0];
        const lat = top.geometry?.location?.lat;
        const lng = top.geometry?.location?.lng;
        if (typeof lat === 'number' && typeof lng === 'number') {
          res.json({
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
        res.json({ ok: true, found: false, result: null });
        return;
      }

      // Fallback to Places API (New) Text Search when address is provided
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
          res.status(429).json({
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
          res.json({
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

      res.status(502).json({
        error: data.error_message || `Geocoding gagal (${data.status || 'UNKNOWN'}).`,
        status: data.status || 'UNKNOWN',
      });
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
        res.status(400).json({ error: 'Gambar KTP tidak ditemukan.' });
        return;
      }

      if (imageBase64.length > MAX_BASE64_LENGTH) {
        res.status(413).json({ error: 'Ukuran gambar KTP terlalu besar. Maksimal 6 MB.' });
        return;
      }

      const cleanedBase64 = imageBase64.includes(',')
        ? imageBase64.split(',')[1].trim()
        : imageBase64.trim();
      if (!cleanedBase64) {
        res.status(400).json({ error: 'Data base64 gambar KTP tidak valid.' });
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
      let usedModel = 'gemini-3.1-flash-lite';

      // Primary: ultra-fast gemini-3.1-flash-lite with MINIMAL thinking (2-4s typical)
      try {
        const fastResp = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents,
            config: {
              responseMimeType: 'application/json',
              responseSchema: ktpResponseSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
          18000,
          'OCR cepat'
        );
        rawText = (fastResp.text ?? '').trim();
      } catch (fastErr) {
        console.warn(
          'Primary OCR (gemini-3.1-flash-lite) fallback triggered:',
          fastErr instanceof Error ? fastErr.message : fastErr
        );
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
          20000,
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
      const message = error instanceof Error ? error.message : 'Gagal memproses OCR KTP.';
      console.error('OCR KTP Error:', message);
      const statusCode = message.includes('Waktu tunggu habis') ? 504 : 500;
      res.status(statusCode).json({ error: message, elapsedMs: Date.now() - startedAt });
    }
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
