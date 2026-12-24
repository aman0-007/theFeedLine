/**
 * The FeedLine service worker — offline support.
 *
 *   App shell (HTML, CSS, JS, fonts, icons)   precached; stale-while-revalidate
 *   Page navigations                          network first → cached index.html
 *   Firebase JSON (feeds, items, users)       network first (4 s) → last copy
 *   Algolia (threads; search and users)       network first (4 s) → last copy
 *   Live endpoints & event streams            never touched (always live)
 *
 * Online, every API request still goes to the network, so the reader always
 * gets the latest news; cached copies are used only when the network fails or
 * stalls.
 *
 * Bump SHELL_VERSION on every release (and update SHELL when files are added or
 * renamed). Bump DATA_VERSION only if cached API responses become unusable: it
 * deletes everything readers have available offline.
 */

const SHELL_VERSION = 'v5';
const DATA_VERSION = 'v4';
const SHELL_CACHE = `feedline-shell-${SHELL_VERSION}`;
const API_CACHE = `feedline-api-${DATA_VERSION}`;
const THREADS_CACHE = `feedline-threads-${DATA_VERSION}`;
const SEARCH_CACHE = `feedline-search-${DATA_VERSION}`; // apart, so searches can't push out threads
const CURRENT = new Set([SHELL_CACHE, API_CACHE, THREADS_CACHE, SEARCH_CACHE]);

const NETWORK_TIMEOUT = 4000;
const LIMITS = { [API_CACHE]: 800, [THREADS_CACHE]: 150, [SEARCH_CACHE]: 60 };

const FIREBASE_HOST = 'hacker-news.firebaseio.com';
const ALGOLIA_HOST = 'hn.algolia.com';
/** Firebase paths that only make sense live. */
const LIVE_ONLY = /\/v0\/(updates|maxitem)\.json$/;

const SHELL = [
  './',
  'index.html',
  'manifest.json',
  'favicon.ico',
  'assets/fonts/inter-wght.woff2',
  'assets/fonts/newsreader-opsz-italic.woff2',
  'assets/fonts/newsreader-opsz.woff2',
  'assets/icons/apple-touch-icon.png',
  'assets/icons/favicon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-192.png',
  'assets/icons/icon-maskable-512.png',
  'assets/icons/icon.svg',
  'css/base.css',
  'css/components/bottom-nav.css',
  'css/components/comments.css',
  'css/components/controls.css',
  'css/components/empty-state.css',
  'css/components/filters.css',
  'css/components/highlights.css',
  'css/components/interests.css',
  'css/components/page-header.css',
  'css/components/prose.css',
  'css/components/pwa.css',
  'css/components/rail.css',
  'css/components/reading.css',
  'css/components/sidebar.css',
  'css/components/skeleton.css',
  'css/components/story-card.css',
  'css/components/story-page.css',
  'css/components/topbar.css',
  'css/layout.css',
  'css/tokens.css',
  'js/components/comment.js',
  'js/components/empty-state.js',
  'js/components/filters.js',
  'js/components/highlights.js',
  'js/components/hit-list.js',
  'js/components/icons.js',
  'js/components/load-more.js',
  'js/components/page-header.js',
  'js/components/reading-progress.js',
  'js/components/rail.js',
  'js/components/shell.js',
  'js/components/story-card.js',
  'js/components/story-detail.js',
  'js/components/story-list.js',
  'js/components/theme-switch.js',
  'js/config.js',
  'js/main.js',
  'js/pwa.js',
  'js/router.js',
  'js/services/algolia.js',
  'js/services/cache.js',
  'js/services/firebase.js',
  'js/services/hn.js',
  'js/services/http.js',
  'js/services/interests.js',
  'js/services/library.js',
  'js/services/normalize.js',
  'js/theme.js',
  'js/utils/concurrency.js',
  'js/utils/format.js',
  'js/utils/html.js',
  'js/utils/sanitize.js',
  'js/utils/text.js',
  'js/views/feed-view.js',
  'js/views/interests-view.js',
  'js/views/item-view.js',
  'js/views/library-view.js',
  'js/views/placeholder-views.js',
  'js/views/reading-tracker.js',
  'js/views/search-view.js',
  'js/views/shared.js',
  'js/views/user-view.js',
];

/* ---- Lifecycle ------------------------------------------------------------ */

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // `reload` bypasses the HTTP cache so a new version never precaches stale files.
    await cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('feedline-') && !CURRENT.has(n)).map((n) => caches.delete(n)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

/* ---- Routing -------------------------------------------------------------- */

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.get('accept')?.includes('text/event-stream')) return; // live streams

  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(navigation(event));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(event, request));
    return;
  }

  if (url.hostname === FIREBASE_HOST) {
    if (LIVE_ONLY.test(url.pathname)) return;
    event.respondWith(networkFirst(event, request, API_CACHE));
    return;
  }

  if (url.hostname === ALGOLIA_HOST && url.pathname.startsWith('/api/v1/')) {
    const isThread = url.pathname.startsWith('/api/v1/items/');
    event.respondWith(networkFirst(event, request, isThread ? THREADS_CACHE : SEARCH_CACHE));
  }
});

/** Hash routing means every page is index.html; offline, serve the shell. */
async function navigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    return (await cache.match('index.html')) ?? (await cache.match('./')) ?? Response.error();
  }
}

/** Serve the cached file instantly; refresh it in the background. */
async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const refresh = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  return (await refresh) ?? Response.error();
}

/**
 * Fresh data whenever the network answers. If it fails, or stalls past
 * NETWORK_TIMEOUT while a cached copy exists, answer from cache — the network
 * request keeps going and updates the cache for next time.
 */
async function networkFirst(event, request, cacheName) {
  const cache = await caches.open(cacheName);

  const network = fetch(request).then((response) => {
    if (response.ok) {
      event.waitUntil(cache.put(request, response.clone()).then(() => trim(cacheName)));
    }
    return response;
  });
  event.waitUntil(network.catch(() => {}));

  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT, 'timeout'));

  try {
    const first = await Promise.race([network, timeout]);
    if (first !== 'timeout') return first;
    const cached = await cache.match(request);
    return cached ?? (await network);
  } catch {
    // Offline or DNS failure. A network error (not a fake 5xx) lets the app
    // show its own "You appear to be offline" state when nothing is cached.
    return (await cache.match(request)) ?? Response.error();
  }
}

/** Keep runtime caches bounded; Cache keys come back oldest first. */
async function trim(cacheName) {
  const limit = LIMITS[cacheName];
  if (!limit) return;
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  const excess = keys.length - limit;
  for (let i = 0; i < excess; i += 1) await cache.delete(keys[i]);
}

/* ---- Messages from the page ---------------------------------------------- */

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});
