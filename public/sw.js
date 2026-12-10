// 86 Board service worker: lets the page open with no Wi-Fi.
//
// It keeps a copy of the page's own files (HTML, CSS, JS, icons). It always
// tries the network first, so updates show straight away when online, and
// falls back to the copy when offline.
//
// It never stores board data: /api/... and styles.json always go to the server.
// (The page keeps its own copy of the last board it saw, for offline viewing.)

const CACHE = '86board-shell-v2';
const SHELL = [
  '/',
  '/colours.css',
  '/app.css',
  '/app.js',
  '/dom.js',
  '/grid.js',
  '/search.js',
  '/sync.js',
  '/lock.js',
  '/delivery.js',
  '/history.js',
  '/settings.js',
  '/manifest.webmanifest',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/styles.json') return; // board data: server only

  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? '/' : req, copy));
      }
      return res;
    } catch {
      const cached = await caches.match(req.mode === 'navigate' ? '/' : req);
      return cached || Response.error();
    }
  })());
});
