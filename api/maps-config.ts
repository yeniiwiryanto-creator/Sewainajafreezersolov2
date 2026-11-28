import type { IncomingMessage, ServerResponse } from 'http';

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

function resolveBrowserMapsApiKey(): string {
  const candidates = [
    process.env.VITE_GOOGLE_MAPS_API_KEY,
    process.env.GOOGLE_MAPS_BROWSER_API_KEY,
    process.env.GOOGLE_MAPS_API_KEY,
    process.env.GOOGLE_MAPS_PLATFORM_API_KEY,
    process.env.GMP_API_KEY,
    process.env.GMAPS_API_KEY,
    process.env.MAPS_API_KEY,
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
  ];
  for (const raw of candidates) {
    const key = sanitizeEnvKey(raw);
    if (key) return key;
  }
  return '';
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

export default function handler(req: IncomingMessage, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  const apiKey = resolveBrowserMapsApiKey();
  sendJson(res, 200, {
    ok: true,
    configured: Boolean(apiKey),
    apiKey,
  });
}
