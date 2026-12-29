// Rupee Radar's service worker: what lets the app be installed, open fast
// and show something when there's no internet.
//
// v4.4: it keeps the app's own files (code, styles, icons, pages) and the
// pinned Supabase library on the device. A release's files never change
// (each URL carries the release, ?v=…), so they're served from the device
// straight away; a new release is a new worker that fetches its own copy
// and drops the old one. Pages still come from the network first, so a new
// release shows at once; the kept copy is for when there's no internet.
//
// It keeps none of your data: Supabase requests go past it untouched. (Home
// keeps its own last-seen numbers in the page's storage: js/utils/snapshot.js.)
// The deploy writes the commit over __ASSET_VERSION__.

const VERSION = '__ASSET_VERSION__';
const APP_CACHE = `rr-app-${VERSION}`;
const CDN_CACHE = 'rr-cdn-v1'; // pinned versions: kept across releases
const FONT_CACHE = 'rr-fonts-v1';
// Not stamped (running straight from the folder): keep nothing, so edits show.
const STAMPED = !VERSION.startsWith('__');

// The list is written by scripts/build.mjs.
// files:start
const APP_FILES = [
  '404.html',
  'accounts.html',
  'assets/apple-touch-icon.png',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-maskable-512.png',
  'assets/logo.svg',
  'budgets.html',
  'categories.html',
  'css/styles.css',
  'forgot-password.html',
  'index.html',
  'insights.html',
  'js/auth.js',
  'js/charts/breakdown.js',
  'js/charts/calendar.js',
  'js/charts/flow.js',
  'js/charts/kit.js',
  'js/charts/month-bars.js',
  'js/charts/networth.js',
  'js/charts/spark.js',
  'js/charts/trend.js',
  'js/config.js',
  'js/i18n.js',
  'js/i18n/gu.js',
  'js/i18n/hi.js',
  'js/lock-init.js',
  'js/not-found.js',
  'js/offline.js',
  'js/pages/accounts.js',
  'js/pages/budgets.js',
  'js/pages/categories.js',
  'js/pages/dashboard.js',
  'js/pages/forgot-password.js',
  'js/pages/insights.js',
  'js/pages/login.js',
  'js/pages/profile.js',
  'js/pages/recurring.js',
  'js/pages/register.js',
  'js/pages/reset-password.js',
  'js/prefs.js',
  'js/pwa.js',
  'js/services/accounts.js',
  'js/services/app-lock.js',
  'js/services/avatar.js',
  'js/services/budgets.js',
  'js/services/cards.js',
  'js/services/categories.js',
  'js/services/profile.js',
  'js/services/recurring.js',
  'js/services/settings.js',
  'js/services/transactions.js',
  'js/supabaseClient.js',
  'js/theme-init.js',
  'js/ui/account-icons.js',
  'js/ui/account-menu.js',
  'js/ui/budget-alerts.js',
  'js/ui/budget-dialog.js',
  'js/ui/budget-view.js',
  'js/ui/card-sheet.js',
  'js/ui/card-view.js',
  'js/ui/due-list.js',
  'js/ui/extra-dialog.js',
  'js/ui/language-switch.js',
  'js/ui/lock-screen.js',
  'js/ui/lock-settings.js',
  'js/ui/pay-bill.js',
  'js/ui/pin-pad.js',
  'js/ui/privacy-toggle.js',
  'js/ui/recurring-dialog.js',
  'js/ui/starting-balances.js',
  'js/ui/tab-bar.js',
  'js/utils/balance.js',
  'js/utils/budgets.js',
  'js/utils/cards.js',
  'js/utils/dom.js',
  'js/utils/errors.js',
  'js/utils/export.js',
  'js/utils/format.js',
  'js/utils/insights.js',
  'js/utils/motion.js',
  'js/utils/password-toggle.js',
  'js/utils/period.js',
  'js/utils/person.js',
  'js/utils/recurring.js',
  'js/utils/snapshot.js',
  'js/version.js',
  'login.html',
  'manifest.webmanifest',
  'offline.html',
  'profile.html',
  'recurring.html',
  'register.html',
  'reset-password.html',
];
const CDN_FILES = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm'];
// files:end

// Unstamped, only the offline page and what it needs to look like the app.
const OFFLINE_FILES = ['offline.html', 'css/styles.css', 'js/theme-init.js', 'js/offline.js', 'assets/logo.svg'];

const inScope = (path) => new URL(path, self.registration.scope).href;
const versioned = (path) => (path.endsWith('.html') || path.endsWith('.webmanifest') ? inScope(path) : `${inScope(path)}?v=${VERSION}`);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (STAMPED) {
      const cache = await caches.open(APP_CACHE);
      // One by one, so one missing file doesn't stop the rest.
      await Promise.all(APP_FILES.map((path) =>
        cache.add(new Request(versioned(path), { cache: 'reload' })).catch(() => {})));
      const cdn = await caches.open(CDN_CACHE);
      await Promise.all(CDN_FILES.map(async (url) => {
        if (!(await cdn.match(url))) await cdn.add(new Request(url, { mode: 'cors' })).catch(() => {});
      }));
    } else {
      const cache = await caches.open(APP_CACHE);
      await Promise.all(OFFLINE_FILES.map((path) =>
        cache.add(new Request(inScope(path), { cache: 'reload' })).catch(() => {})));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => (key.startsWith('rr-app-') && key !== APP_CACHE) || key.startsWith('rr-offline-'))
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// From the device if kept, otherwise the network (and keep it).
async function deviceFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const kept = await cache.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone()).catch(() => {});
  return response;
}

// The network if it answers, otherwise the kept copy (or `fallback`).
async function networkFirst(request, fallback) {
  try {
    const response = await fetch(request);
    if (response.ok && STAMPED) {
      const cache = await caches.open(APP_CACHE);
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (error) {
    const url = new URL(request.url);
    const kept = await caches.match(request, { ignoreSearch: true })
      || (url.pathname.endsWith('/') ? await caches.match(inScope('index.html')) : null);
    if (kept) return kept;
    if (fallback) {
      const page = await caches.match(inScope(fallback));
      if (page) return page;
    }
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    // A page: from the network; offline, the kept page or offline.html.
    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request, 'offline.html').catch(() => Response.error()));
      return;
    }
    if (!STAMPED) {
      // Running from the folder: files as they are, except the offline
      // page's own, kept for when there's no internet.
      if (OFFLINE_FILES.some((path) => url.href.split('?')[0] === inScope(path))) {
        event.respondWith(networkFirst(request).catch(() => Response.error()));
      }
      return;
    }
    // A file of this release: never changes.
    if (STAMPED && url.searchParams.get('v') === VERSION) {
      event.respondWith(deviceFirst(request, APP_CACHE));
      return;
    }
    // Anything else of ours (unstamped, an older release's file): as usual,
    // with the kept copy when offline.
    event.respondWith(networkFirst(request));
    return;
  }

  // The pinned Supabase library and what it imports (exact versions only).
  if (STAMPED && url.hostname === 'cdn.jsdelivr.net' && /@\d+\.\d+\.\d+\//.test(url.pathname)) {
    event.respondWith(deviceFirst(request, CDN_CACHE));
    return;
  }

  // Fonts: the kept copy, refreshed in the background.
  if (STAMPED && (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com')) {
    event.respondWith((async () => {
      const cache = await caches.open(FONT_CACHE);
      const kept = await cache.match(request);
      const fresh = fetch(request).then((response) => {
        if (response.ok || response.type === 'opaque') cache.put(request, response.clone()).catch(() => {});
        return response;
      });
      if (kept) {
        event.waitUntil(fresh.catch(() => {}));
        return kept;
      }
      return fresh;
    })());
  }
  // Supabase and everything else: untouched.
});
