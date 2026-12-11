/*
 * Task Tracer service worker (template).
 *
 * This file is the SOURCE template. `scripts/build-sw.mjs` scans dist/
 * after `vite build`, computes a content hash over the precache bundle,
 * and writes dist/sw.js with __SW_VERSION__ and __PRECACHE_MANIFEST__
 * replaced. The placeholders below are valid JS so the raw template is
 * harmless if ever served directly (dev server: registration is
 * production-only, see src/pwa/register.ts).
 *
 * Semantics preserved from the v5.3.0 worker:
 *  - atomic precache: a candidate bundle that fails to precache fully
 *    is discarded, the previous complete bundle stays usable offline;
 *  - old clients keep their bundle: hashed asset URLs of a previous
 *    version are served from that version's cache, never mixed with
 *    new bytes, and cleanup never deletes a cache a live client is
 *    still running (clients report via CLIENT_VERSION; unknown clients
 *    are asked via REPORT_CLIENT_VERSION and cleanup defers);
 *  - cleanup of old bundle caches happens only after activation
 *    (plus when a client-version report resolves an unknown client),
 *    never during install, and unrelated caches are preserved;
 *  - notificationclick focuses an existing window and posts
 *    { type: 'task-tracer:notification-click', taskId, pendingCount }
 *    (pendingCount = other notifications still showing; the page
 *    opens Focus for the task, or Today when several are pending),
 *    else opens ./?task=<id> — or ./index.html (Today) when other
 *    notifications are pending or there is no task.
 *
 * Difference from v5: a new worker does NOT skipWaiting on install
 * when an older worker is active. It waits; the page shows an update
 * prompt and only posts SKIP_WAITING after the user accepts and no
 * unsaved draft exists (src/pwa). First install activates normally.
 */
const VERSION = '__SW_VERSION__';
const PRECACHE = /* __PRECACHE_MANIFEST__ */ [];
const CACHE_PREFIX = 'task-tracer-';
const CACHE_NAME = `${CACHE_PREFIX}v${VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime`;
const SCOPE_URL = new URL('./', self.registration.scope);
const INDEX_URL = new URL('./index.html', self.registration.scope);
const PRECACHE_URLS = new Set(
  PRECACHE.map((asset) => new URL(asset, self.registration.scope).href),
);
// clientId -> cache name of the bundle that client is running.
const clientBundles = new Map();
const requestedClientVersions = new Set();

function isBundleCache(name) {
  return /^task-tracer-v\d+\.\d+\.\d+(?:-[0-9a-z]+)?$/.test(name);
}

function bundleSemver(name) {
  const match = /^task-tracer-v(\d+)\.(\d+)\.(\d+)/.exec(name);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function isOlderOrSameBundle(name) {
  const candidate = bundleSemver(name);
  const current = bundleSemver(CACHE_NAME);
  if (!candidate || !current) return false;
  for (let i = 0; i < 3; i += 1) {
    if (candidate[i] !== current[i]) return candidate[i] < current[i];
  }
  return true; // same semver, different content hash: superseded build
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const existed = (await caches.keys()).includes(CACHE_NAME);
      try {
        const cache = await caches.open(CACHE_NAME);
        if (existed && (await isBundleComplete(cache))) {
          // Same content hash already installed (e.g. re-registration
          // after unregister): nothing to fetch.
          return;
        }
        // cache:'reload' bypasses the HTTP cache so a stale immutable
        // response can never poison the new bundle. addAll is atomic
        // per spec batch: any failure rejects and we discard below.
        await cache.addAll(
          PRECACHE.map(
            (asset) =>
              new Request(new URL(asset, self.registration.scope), {
                cache: 'reload',
              }),
          ),
        );
        if (!(await isBundleComplete(cache))) {
          throw new Error('Incomplete installed bundle');
        }
      } catch (error) {
        if (!existed) await caches.delete(CACHE_NAME);
        throw error;
      }
      // No skipWaiting here when an older worker is active: the page
      // decides (update prompt + unsaved-draft guard). With no active
      // worker this install activates on its own.
    })(),
  );
});

async function isBundleComplete(cache) {
  for (const url of PRECACHE_URLS) {
    if (!(await cache.match(url))) return false;
  }
  return true;
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      await cleanupOldBundleCaches();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data.type !== 'string') return;
  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }
  if (data.type === 'GET_VERSION') {
    // Version handshake: page asks which bundle a worker serves.
    event.ports?.[0]?.postMessage({ type: 'SW_VERSION', version: VERSION });
    return;
  }
  if (data.type !== 'CLIENT_VERSION' || typeof data.version !== 'string') return;
  // Accept legacy "5.3.0" and current "6.0.0-<hash>" reports.
  if (!/^\d+\.\d+\.\d+(?:-[0-9a-z]+)?$/.test(data.version)) return;
  if (!event.source?.id || event.source.type !== 'window') return;
  clientBundles.set(event.source.id, `${CACHE_PREFIX}v${data.version}`);
  requestedClientVersions.delete(event.source.id);
  event.waitUntil(cleanupOldBundleCaches());
});

self.addEventListener('notificationclick', (event) => {
  const taskId = event.notification.data?.taskId;
  const clickedTag = event.notification.tag;
  event.notification.close();
  event.waitUntil(
    (async () => {
      // Other notifications still showing (decision 8): with
      // several pending, the click lands on Today, not one Focus.
      let pendingCount = 0;
      try {
        const showing = await self.registration.getNotifications();
        pendingCount = showing.filter((n) => n.tag !== clickedTag).length;
      } catch {
        pendingCount = 0;
      }
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        const url = new URL(client.url);
        if (url.origin !== SCOPE_URL.origin) continue;
        if (!url.pathname.startsWith(SCOPE_URL.pathname)) continue;
        if ('focus' in client) {
          const focused = await client.focus();
          (focused ?? client).postMessage({
            type: 'task-tracer:notification-click',
            pendingCount,
            ...(typeof taskId === 'number' ? { taskId } : {}),
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(
          typeof taskId === 'number' && pendingCount === 0
            ? `./?task=${taskId}`
            : './index.html',
        );
      }
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Never intercept the worker script itself: update checks must hit
  // the network / HTTP cache policy.
  if (url.pathname === new URL('./sw.js', self.registration.scope).pathname) return;
  event.respondWith(serveRequest(event, url));
});

function rememberClient(event, cacheName) {
  const clientId = event.resultingClientId || event.clientId;
  if (clientId && (event.resultingClientId || !clientBundles.has(clientId))) {
    clientBundles.set(clientId, cacheName);
  }
}

async function installedShell() {
  const cache = await caches.open(CACHE_NAME);
  return (await cache.match(INDEX_URL.href)) || (await cache.match(SCOPE_URL.href));
}

async function serveRequest(event, url) {
  const isNavigation = event.request.mode === 'navigate';
  if (isNavigation) {
    // App shell: the activated bundle's index.html, cache-first, so a
    // page load is always one consistent version (query params such
    // as ?capture=1 / share-target / ?task= are read by the app).
    const shell = await installedShell();
    if (shell) {
      rememberClient(event, CACHE_NAME);
      return shell;
    }
    try {
      return await fetch(event.request);
    } catch (error) {
      const fallback = await installedShell();
      if (fallback) return fallback;
      throw error;
    }
  }

  // Exact precache hit in the current bundle.
  if (PRECACHE_URLS.has(url.href)) {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(event.request);
    if (response) return response;
  }

  // Hashed build assets (and any precached path) from an older bundle:
  // an old tab keeps loading its exact asset URLs offline. Exact-URL
  // match only — an uncached version is never served mixed bytes.
  if (url.pathname.startsWith(new URL('./assets/', self.registration.scope).pathname)) {
    for (const name of await caches.keys()) {
      if (!isBundleCache(name) || name === CACHE_NAME) continue;
      const response = await (await caches.open(name)).match(event.request);
      if (response) {
        rememberClient(event, name);
        return response;
      }
    }
    // Cache-first, then network; store for offline (immutable names).
    try {
      const response = await fetch(event.request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(event.request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await caches.match(event.request);
      if (cached) return cached;
      throw error;
    }
  }

  // Runtime cache: fonts, icons, screenshots, manifest, translations
  // and other same-origin GETs — stale-while-revalidate.
  const runtime = await caches.open(RUNTIME_CACHE);
  const cached = await runtime.match(event.request);
  const network = fetch(event.request)
    .then(async (response) => {
      if (response.ok) await runtime.put(event.request, response.clone());
      return response;
    })
    .catch((error) => {
      if (cached) return cached;
      throw error;
    });
  if (cached) {
    event.waitUntil(network.catch(() => undefined));
    return cached;
  }
  return network;
}

async function cleanupOldBundleCaches() {
  // A future bundle may be mid-install; never delete caches under it.
  if (self.registration.installing || self.registration.waiting) return;
  const windows = (
    await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  ).filter((client) => {
    const url = new URL(client.url);
    return url.origin === SCOPE_URL.origin && url.pathname.startsWith(SCOPE_URL.pathname);
  });
  const liveIds = new Set(windows.map((client) => client.id));
  for (const clientId of clientBundles.keys()) {
    if (!liveIds.has(clientId)) clientBundles.delete(clientId);
  }
  for (const clientId of requestedClientVersions) {
    if (!liveIds.has(clientId)) requestedClientVersions.delete(clientId);
  }
  let unknown = false;
  for (const client of windows) {
    if (clientBundles.has(client.id)) continue;
    unknown = true;
    if (!requestedClientVersions.has(client.id)) {
      requestedClientVersions.add(client.id);
      try {
        client.postMessage({ type: 'REPORT_CLIENT_VERSION' });
      } catch {
        /* client gone; next cleanup retries */
      }
    }
  }
  // Some live client's bundle is unknown: deleting anything could
  // break its offline assets. Defer until it reports.
  if (unknown) return;
  const inUse = new Set([CACHE_NAME, ...windows.map((client) => clientBundles.get(client.id))]);
  await Promise.all(
    (await caches.keys())
      .filter((name) => isBundleCache(name) && isOlderOrSameBundle(name) && !inUse.has(name))
      .map((name) => caches.delete(name)),
  );
}
