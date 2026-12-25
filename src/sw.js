const CACHE_NAME = 'transaksi-ap-shell-v5';
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/css/styles.css',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/js/app.js',
  '/js/api.js',
  '/js/format.js',
  '/js/components.js',
  '/js/views/dashboard.js',
  '/js/views/transactions.js',
  '/js/views/payments.js',
  '/js/views/costs.js',
  '/js/views/payouts.js',
  '/js/views/sisihan.js',
  '/js/views/mutations.js',
  '/js/views/master.js',
  '/js/views/audit.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // API selalu network-first (agar data Cloudflare D1 selalu mutakhir)
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({
              error: 'Tidak dapat menyambung ke Cloudflare D1. Periksa koneksi internet, DNS, atau jaringan yang digunakan.',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            }
          )
      )
    );
    return;
  }

  // App shell: tampilkan cache segera, lalu perbarui di latar belakang.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
          })
          .catch(() => cached || caches.match('/index.html'));
        return cached || networkFetch;
      })
    );
  }
});
