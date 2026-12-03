const CACHE_NAME = 'sewain-freezer-soc-v18';
const APP_SHELL_ASSETS = [
  '/manifest.json',
  '/assets/aistudio/ic_sewain_freezer_logo_57c361c8.png',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png'
];

// Hosts & paths that must NEVER be cached or intercepted by the Service Worker
const BYPASS_HOST_PATTERNS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'accounts.google.com',
  'apis.google.com',
  'firebaseapp.com',
  'firebasestorage.googleapis.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
  'tile.openstreetmap.org',
  'nominatim.openstreetmap.org',
  'photon.komoot.io',
  'server.arcgisonline.com'
];

const DEV_BYPASS_PREFIXES = [
  '/api/',
  '/__/auth',
  '/src/',
  '/@vite/',
  '/@fs/',
  '/@id/',
  '/@react-refresh',
  '/node_modules/'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept non-http(s), API endpoints, Vite dev modules, Firebase, or Google Maps calls
  if (!url.protocol.startsWith('http')) return;
  if (DEV_BYPASS_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return;
  if (url.pathname === '/sw.js') return;
  if (BYPASS_HOST_PATTERNS.some((host) => url.hostname.includes(host))) return;

  const isSameOrigin = url.origin === self.location.origin;

  // Navigation requests: Network-first with offline app shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => {
          if (response && response.ok && isSameOrigin) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Scripts & Styles: ALWAYS Network-first so code fixes take effect immediately
  if (isSameOrigin && (request.destination === 'script' || request.destination === 'style')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Static images/icons & Google Fonts: Stale-While-Revalidate
  const isFontAsset =
    url.hostname.includes('fonts.googleapis.com') || url.hostname.includes('fonts.gstatic.com');
  const isStaticAsset =
    isSameOrigin &&
    (request.destination === 'image' ||
      request.destination === 'font' ||
      url.pathname.endsWith('.png') ||
      url.pathname.endsWith('.svg') ||
      url.pathname.endsWith('.json'));

  if (isStaticAsset || isFontAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
