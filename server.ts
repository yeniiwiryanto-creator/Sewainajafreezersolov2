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
    res.json({ ok: true, service: 'sewain-aja-freezer-soc' });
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
