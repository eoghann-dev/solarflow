/* SolarFlow service worker.
 *
 * The client is a Vite-built SPA. Vite fingerprints files in /assets, so those
 * can be cached indefinitely. Navigations are network-first so a new deploy is
 * picked up immediately, and fall back to a standalone offline page. API
 * requests are never intercepted or cached: they contain authenticated data.
 */

const CACHE_PREFIX = 'solarflow'
// Bump this version when changing the precache list or offline page so the
// activate handler removes the previous cache set.
const CACHE_VERSION = 'v1'
const SHELL_CACHE = `${CACHE_PREFIX}-shell-${CACHE_VERSION}`
const ASSET_CACHE = `${CACHE_PREFIX}-assets-${CACHE_VERSION}`
const MAX_ASSET_ENTRIES = 80

const OFFLINE_URL = '/offline.html'
const PRECACHE_URLS = [
  '/',
  '/index.html',
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
]
const CACHEABLE_STATIC_PATHS = new Set([
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
])

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)

      // Reload from the network so a new service worker does not precache a
      // stale shell from the browser's HTTP cache.
      await cache.addAll(
        PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' })),
      )

      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const currentCaches = new Set([SHELL_CACHE, ASSET_CACHE])
      const cacheNames = await caches.keys()

      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(`${CACHE_PREFIX}-`) && !currentCaches.has(name))
          .map((name) => caches.delete(name)),
      )

      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event

  if (request.method !== 'GET') {
    return
  }

  const url = new URL(request.url)

  if (url.origin !== self.location.origin) {
    return
  }

  // Authenticated and user-specific. Never read from or write to a cache.
  if (url.pathname.startsWith('/api/')) {
    return
  }

  // Let the browser handle its own service worker script requests.
  if (url.pathname === '/sw.js') {
    return
  }

  if (url.pathname === OFFLINE_URL) {
    event.respondWith(cacheFirst(request, SHELL_CACHE))
    return
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request, ASSET_CACHE))
    return
  }

  if (url.pathname.startsWith('/icons/')) {
    event.respondWith(staleWhileRevalidate(request, SHELL_CACHE))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request))
    return
  }

  if (CACHEABLE_STATIC_PATHS.has(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, SHELL_CACHE))
  }
})

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request)

    if (isCacheable(response) && isHtmlResponse(response)) {
      const cache = await caches.open(SHELL_CACHE)
      // Every app route is served from the same HTML shell.
      await cache.put('/index.html', response.clone())
    }

    return response
  } catch {
    return (
      (await caches.match(OFFLINE_URL)) ||
      (await caches.match('/index.html')) ||
      new Response('SolarFlow is offline.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    )
  }
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request)

  if (cached) {
    return cached
  }

  const response = await fetch(request)

  if (isCacheable(response)) {
    const cache = await caches.open(cacheName)
    await cache.put(request, response.clone())
    await trimCache(cacheName, MAX_ASSET_ENTRIES)
  }

  return response
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)

  const networkRequest = fetch(request)
    .then(async (response) => {
      if (isCacheable(response)) {
        await cache.put(request, response.clone())
      }

      return response
    })
    .catch(() => null)

  if (cached) {
    return cached
  }

  return (
    (await networkRequest) ||
    new Response('', { status: 504, statusText: 'Gateway Timeout' })
  )
}

function isCacheable(response) {
  if (!response || !response.ok || response.status === 206) {
    return false
  }

  return response.type === 'basic' || response.type === 'default'
}

function isHtmlResponse(response) {
  const contentType = response.headers.get('content-type') || ''

  return contentType.toLowerCase().includes('text/html')
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()

  if (keys.length <= maxEntries) {
    return
  }

  await Promise.all(
    keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)),
  )
}
