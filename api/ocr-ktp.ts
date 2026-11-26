import type { IncomingMessage, ServerResponse } from 'http';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const MAX_BODY_BYTES = 6 * 1024 * 1024; // 6 MB cap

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

function sendJson(res: VercelResponse, statusCode: number, payload: Record<string, unknown>) {
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(statusCode);
    res.json(payload);
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function readJsonBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body as Record<string, unknown>;
    }
    const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    if (text.length > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Ukuran file gambar melebihi batas maksimal (6 MB).');
    }
    try {
      return text.trim() ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      throw new HttpError(400, 'Format payload JSON tidak valid.');
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Ukuran file gambar melebihi batas maksimal (6 MB).');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, 'Format payload JSON tidak valid.');
  }
}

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
  return JSON.parse(cleaned || '{}') as Record<string, unknown>;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const startedAt = Date.now();

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Metode tidak diizinkan. Gunakan POST.' });
    return;
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      sendJson(res, 503, {
        error:
          'GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan GEMINI_API_KEY di Vercel Project Settings > Environment Variables lalu redeploy.',
      });
      return;
    }

    const body = await readJsonBody(req);
    const imageBase64 = body.imageBase64;
    const mimeType = body.mimeType;

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      sendJson(res, 400, { error: 'Gambar KTP tidak ditemukan.' });
      return;
    }

    if (imageBase64.length > MAX_BODY_BYTES) {
      sendJson(res, 413, { error: 'Ukuran gambar KTP terlalu besar. Maksimal 6 MB.' });
      return;
    }

    const cleanedBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1].trim()
      : imageBase64.trim();

    if (!cleanedBase64) {
      sendJson(res, 400, { error: 'Data base64 gambar KTP tidak valid.' });
      return;
    }

    const safeMime =
      typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
        ? mimeType.toLowerCase()
        : 'image/jpeg';

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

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
        14000,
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
        14000,
        'OCR cadangan'
      );
      rawText = (fallbackResp.text ?? '').trim();
    }

    const parsed = parseJsonSafely(rawText);
    sendJson(res, 200, {
      success: true,
      model: usedModel,
      elapsedMs: Date.now() - startedAt,
      data: parsed,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memproses OCR KTP.';
    console.error('Vercel OCR KTP Error:', message);
    const statusCode =
      error instanceof HttpError
        ? error.statusCode
        : message.includes('Waktu tunggu habis')
          ? 504
          : 500;
    sendJson(res, statusCode, {
      error: message,
      elapsedMs: Date.now() - startedAt,
    });
  }
}
