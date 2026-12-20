// Rupee Radar's service worker (v3.5): what lets the app be installed, and
// what it shows when there's no internet.
//
// It keeps nothing of yours. Pages always come from the network, so a new
// release shows straight away; only when the network fails does it answer,
// with offline.html. Supabase, the fonts and the CDN are never touched: their
// requests go past it. The deploy writes the commit over __ASSET_VERSION__,
// so every release is a new worker with a fresh copy of the offline page.

const VERSION = '__ASSET_VERSION__';
const CACHE = `rr-offline-${VERSION}`;

// The offline page and what it needs to look like the app. Stored without
// their ?v=, and matched ignoring it.
const OFFLINE_FILES = ['offline.html', 'css/styles.css', 'js/theme-init.js', 'js/offline.js', 'assets/logo.svg'];

const inScope = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(OFFLINE_FILES.map((path) => new Request(inScope(path), { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('rr-offline-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // A page: from the network; the offline page when that fails.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(inScope('offline.html'), { ignoreSearch: true })) || Response.error()),
    );
    return;
  }

  // The offline page's own files: the network first, the stored copy when
  // it fails. Everything else goes past untouched.
  const offlineFile = OFFLINE_FILES.some((path) => url.href.split('?')[0] === inScope(path));
  if (offlineFile) {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error()),
    );
  }
});
