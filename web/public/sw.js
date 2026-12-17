const APP_CACHE = 'syncpdf-app-shell-v2';
const SHELL_ASSETS = [
  '/',
  '/pdf.worker.min.mjs',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== APP_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function fetchWithTimeout(req, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(req, { signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept API routes, Firebase, or Google Drive network requests
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  // Immutable Next.js static chunks & worker: Cache-First for instant loads on slow data
  if (
    url.pathname.startsWith('/_next/static/') ||
    SHELL_ASSETS.includes(url.pathname) && url.pathname !== '/'
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Navigation & root shell: fast network (1.8s timeout) with instant cache fallback on slow/offline data
  event.respondWith(
    (async () => {
      const cached = await caches.match(req);
      try {
        const netRes = await fetchWithTimeout(req, cached ? 1800 : 8000);
        if (netRes.ok && (url.pathname === '/' || req.mode === 'navigate')) {
          const clone = netRes.clone();
          caches.open(APP_CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return netRes;
      } catch {
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const rootCached = await caches.match('/');
          if (rootCached) return rootCached;
        }
        return new Response('Offline', { status: 503 });
      }
    })()
  );
});
