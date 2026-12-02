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

function normalizeGeminiOcrError(error: unknown): {
  httpStatus: number;
  retryable: boolean;
  userMessage: string;
  logMessage: string;
} {
  if (error instanceof HttpError) {
    return {
      httpStatus: error.statusCode,
      retryable: error.statusCode >= 500 || error.statusCode === 429 || error.statusCode === 408,
      userMessage: error.message,
      logMessage: error.message,
    };
  }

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

  if (extractedCode === 404 || extractedStatus === 'NOT_FOUND') {
    return {
      httpStatus: 503,
      retryable: true,
      userMessage: 'Server AI sedang sibuk. Silakan coba beberapa saat lagi.',
      logMessage: rawMessage,
    };
  }

  if (error instanceof SyntaxError) {
    return {
      httpStatus: 502,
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
        error: 'Layanan pemindaian AI belum dikonfigurasi di server. Silakan isi biodata pelanggan secara manual.',
        retryable: false,
      });
      return;
    }

    const body = await readJsonBody(req);
    const imageBase64 = body.imageBase64;
    const mimeType = body.mimeType;

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      sendJson(res, 400, { error: 'Gambar KTP tidak ditemukan.', retryable: false });
      return;
    }

    if (imageBase64.length > MAX_BODY_BYTES) {
      sendJson(res, 413, { error: 'Ukuran gambar KTP terlalu besar. Maksimal 6 MB.', retryable: false });
      return;
    }

    const cleanedBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1].trim()
      : imageBase64.trim();

    if (!cleanedBase64) {
      sendJson(res, 400, { error: 'Data gambar KTP tidak valid.', retryable: false });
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
        12000,
        'OCR cepat'
      );
      rawText = (fastResp.text ?? '').trim();
    } catch (fastErr) {
      const primaryInfo = normalizeGeminiOcrError(fastErr);
      console.warn('Primary OCR (gemini-3.1-flash-lite) failed:', primaryInfo.logMessage);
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
        12000,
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
    const info = normalizeGeminiOcrError(error);
    console.error('Vercel OCR KTP Error:', info.logMessage);
    sendJson(res, info.httpStatus, {
      error: info.userMessage,
      retryable: info.retryable,
      elapsedMs: Date.now() - startedAt,
    });
  }
}
