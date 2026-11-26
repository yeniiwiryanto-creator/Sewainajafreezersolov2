import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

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
      type: Type.NUMBER,
      description: 'Skor keyakinan 0 sampai 100 berdasarkan keterbacaan visual field pada KTP.',
    },
  },
  required: ['value', 'confidence'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sewain-aja-freezer-soc' });
  });

  app.post('/api/ocr-ktp', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body ?? {};
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Gambar KTP tidak ditemukan.' });
        return;
      }

      const cleanedBase64 = imageBase64.includes(',')
        ? imageBase64.split(',')[1]
        : imageBase64;
      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('image/')
          ? mimeType
          : 'image/jpeg';

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: cleanedBase64,
              },
            },
            {
              text: [
                'Ekstrak seluruh data dari foto e-KTP Indonesia ini secara akurat ke dalam JSON terstruktur.',
                'Aturan ketat:',
                '1. NIK harus tepat 16 digit angka tanpa spasi jika terbaca jelas.',
                '2. tanggalLahir harus berformat DD-MM-YYYY (contoh: 17-08-1990).',
                '3. jenisKelamin harus dinormalisasi menjadi persis "Laki-laki" atau "Perempuan".',
                '4. rtRw berformat "001/002" atau sesuai yang tertera pada KTP.',
                '5. Berikan skor confidence 0-100 yang jujur per field: >=85 jika sangat jelas, 50-79 jika agak kabur/terpotong, <50 jika tidak terbaca atau tidak yakin.',
                '6. Jika suatu field tidak terlihat atau bukan foto KTP, isi value "" dan confidence 0.',
              ].join('\n'),
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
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
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json({ success: true, data: parsed });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal memproses OCR KTP.';
      console.error('OCR KTP Error:', message);
      res.status(500).json({ error: message });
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
