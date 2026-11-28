import type { IncomingMessage, ServerResponse } from 'http';

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
}

export default function handler(req: IncomingMessage, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  const hasMapsKey = [
    process.env.GOOGLE_MAPS_SERVER_API_KEY,
    process.env.GOOGLE_MAPS_API_KEY,
    process.env.GOOGLE_MAPS_PLATFORM_API_KEY,
    process.env.GMP_API_KEY,
    process.env.GMAPS_API_KEY,
    process.env.MAPS_API_KEY,
    process.env.VITE_GOOGLE_MAPS_API_KEY,
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY,
  ].some((raw) => {
    const cleaned = (raw || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
    return cleaned.length >= 20 && !/^(MY_|YOUR_|REPLACE_|CHANGE_ME|PLACEHOLDER)/i.test(cleaned);
  });

  const payload = {
    ok: true,
    service: 'sewain-aja-freezer-soc',
    runtime: 'vercel',
    mapsConfigured: hasMapsKey,
  };
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(200);
    res.json(payload);
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}
