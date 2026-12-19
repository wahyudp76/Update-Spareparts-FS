// PG2 Dashboard service worker — network-first with robust cache-busting
const CACHE = 'pg2-dashboard-v73';
const CACHE_PREFIX = 'pg2-dashboard-v';
const ASSETS = [
  './',
  './index.html',
  './data-adapter.js?v=73',
  './app.js?v=73',
  './operations.js?v=73',
  './ops-metrics.js?v=73',
  './operations.css?v=73',
  './config.js?v=73',
  './assets/tailwind.css?v=73',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/icon-maskable.svg',
  './assets/favicon.svg',
  './assets/favicon-32.png',
  './assets/icon-192.png',
  './assets/apple-touch-icon.png'
];
// data.json TIDAK di-precache: selalu diambil fresh dari jaringan.

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('install', e => {
  e.waitUntil(
    // cache:'reload' → precache SELALU dari jaringan, bukan dari HTTP cache browser
    // (GitHub Pages memberi max-age=600; tanpa ini SW baru bisa menyimpan app.js LAMA).
    caches.open(CACHE).then(c => c.addAll(ASSETS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  // Jangan intercept POST/call ke script.google.com (endpoint write)
  if (url.hostname === 'script.google.com') return;

  // Jangan intercept request ke Google Sheets (export CSV)
  if (url.hostname === 'docs.google.com') return;

  // Jangan intercept request API / RPC / Edge Function Supabase
  if (url.hostname.endsWith('.supabase.co')) return;

  // Cache hanya resource aplikasi sendiri. Request bertimestamp adalah data segar;
  // menyimpan setiap timestamp akan membuat Cache Storage terus membesar.
  if (url.origin !== self.location.origin) return;
  if (url.searchParams.has('t')) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }));
    return;
  }

  // Strategi network-first untuk request lain (stale cache hanya sebagai fallback).
  // cache:'no-cache' → selalu revalidasi ke server (ETag/304), supaya app.js/index.html
  // tidak tertahan di HTTP cache browser hingga 10 menit setelah deploy.
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(e.request))
  );
});
