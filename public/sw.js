const APP_CACHE = 'brickvault-app-v1';
const IMAGE_CACHE = 'brickvault-images-v1';
const API_CACHE = 'brickvault-api-v1';

const PRECACHE_URLS = ['/', '/manifest.json', '/apple-touch-icon.png'];

const IMAGE_HOSTS = [
  'images.brickset.com',
  'cdn.rebrickable.com',
  'www.lego.com',
  'www.brickeconomy.com',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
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
            .filter((k) => ![APP_CACHE, IMAGE_CACHE, API_CACHE].includes(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'PRECACHE_IMAGES' || !Array.isArray(data.urls)) return;
  const urls = data.urls.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u)).slice(0, 250);
  event.waitUntil(
    caches.open(IMAGE_CACHE).then(async (cache) => {
      for (const url of urls) {
        try {
          const existing = await cache.match(url);
          if (existing) continue;
          const req = new Request(url, { mode: 'no-cors' });
          const resp = await fetch(req);
          if (resp && (resp.ok || resp.type === 'opaque')) {
            await cache.put(url, resp);
          }
        } catch {
          // Skip unreachable external images cleanly
        }
      }
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept Firebase Auth / Firestore traffic
  if (
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('firebaseapp.com') ||
    url.hostname.includes('gstatic.com') ||
    url.hostname.includes('google.com')
  ) {
    return;
  }

  // 1. HTML navigations: Network-first so new deploys appear immediately, fallback to cached shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(APP_CACHE).then((c) => c.put('/', copy)).catch(() => undefined);
          }
          return resp;
        })
        .catch(() => caches.match('/').then((cached) => cached || caches.match(request)))
    );
    return;
  }

  // 2. Same-origin hashed Vite assets & static icons: Cache-first
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/assets/') ||
      url.pathname === '/manifest.json' ||
      url.pathname === '/apple-touch-icon.png')
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((resp) => {
            if (resp && resp.ok) {
              const copy = resp.clone();
              caches.open(APP_CACHE).then((c) => c.put(request, copy)).catch(() => undefined);
            }
            return resp;
          })
      )
    );
    return;
  }

  // 3. Read-only Coming Soon API: Network-first with offline cache fallback
  if (url.origin === self.location.origin && url.pathname === '/api/coming-soon') {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(API_CACHE).then((c) => c.put('/api/coming-soon', copy)).catch(() => undefined);
          }
          return resp;
        })
        .catch(() => caches.match('/api/coming-soon'))
    );
    return;
  }

  // 4. External LEGO set product thumbnails: Cache-first with background refresh
  if (IMAGE_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then((cache) =>
        cache.match(request.url).then((cached) => {
          const networkFetch = fetch(request)
            .then((resp) => {
              if (resp && (resp.ok || resp.type === 'opaque')) {
                cache.put(request.url, resp.clone()).catch(() => undefined);
              }
              return resp;
            })
            .catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
  }
});
