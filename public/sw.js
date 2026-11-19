// Ruang Tim's service worker (SPEC "Phase 5", PWA). It keeps only what holds no account data: the /app shell (the
// same HTML for everyone, marked by src/project/head.tsx) and hashed production assets. API answers are never cached
// here; the app keeps its own offline copy per user in IndexedDB (src/features/ruangtim/app/offline.ts).
// Adapted from usecase/catatbareng's public/sw.js.
const CACHE_PREFIX = 'ruangtim-shell-'
const CACHE_NAME = `${CACHE_PREFIX}v1`
const SHELL_PATH = '/app'
const SHELL_MARKER = '<meta name="ruangtim-shell" content="app"'
let generation = 0

const appPath = path => path === '/app' || path.startsWith('/app/')
const staticAsset = url => url.origin === self.location.origin && !url.search &&
  /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|ttf|png|jpe?g|webp|avif|svg|ico)$/.test(url.pathname)
const safeStaticResponse = response => response.ok && !response.redirected && response.type !== 'opaque' &&
  !/(?:no-store|private)/i.test(response.headers.get('Cache-Control') || '') && response.headers.get('Vary') !== '*'

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

async function appClient(clientId) {
  const client = clientId ? await self.clients.get(clientId) : null
  if (!client) return null
  const url = new URL(client.url)
  return url.origin === self.location.origin && appPath(url.pathname) ? client : null
}

async function cacheAsset(url, expectedGeneration) {
  if (!staticAsset(url)) return
  const cache = await caches.open(CACHE_NAME)
  if (await cache.match(url.href)) return
  const response = await fetch(url.href, { credentials: 'omit', cache: 'no-cache', redirect: 'error' })
  if (expectedGeneration !== generation) return
  if (!safeStaticResponse(response)) throw new Error('Unsafe or unavailable production asset.')
  if (expectedGeneration === generation) await cache.put(url.href, response)
}

const reply = (event, ok) => event.ports[0]?.postMessage({ ok })

self.addEventListener('message', event => {
  if (!event.source?.url || new URL(event.source.url).origin !== self.location.origin) return
  if (event.data?.type === 'RUANGTIM_CLEAR_SHELL') {
    event.waitUntil((async () => {
      generation++
      await Promise.all((await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX)).map(key => caches.delete(key)))
      reply(event, true)
    })())
    return
  }
  if (event.data?.type !== 'RUANGTIM_WARM_SHELL') return
  event.waitUntil((async () => {
    const client = await appClient(event.source?.id)
    if (!client) { reply(event, false); return }
    const expectedGeneration = generation
    const response = await fetch(SHELL_PATH, { cache: 'no-store', redirect: 'follow', credentials: 'same-origin' })
    // Only a page carrying the marker is stored: the signed-in /app shell, never a login page or a redirect.
    if (!response.ok || response.redirected || !response.headers.get('Content-Type')?.includes('text/html') ||
      !(await response.clone().text()).includes(SHELL_MARKER) || expectedGeneration !== generation) {
      reply(event, false)
      return
    }
    const cache = await caches.open(CACHE_NAME)
    if (expectedGeneration !== generation) return
    await cache.put(SHELL_PATH, response)
    // The first visit loaded its scripts before this worker existed: warm the URLs the page saw.
    const assets = Array.isArray(event.data.assets) ? event.data.assets.filter(value => typeof value === 'string').slice(0, 300) : []
    const results = await Promise.allSettled(assets.map(value => {
      try { return cacheAsset(new URL(value, self.location.origin), expectedGeneration) } catch { return Promise.resolve() }
    }))
    reply(event, expectedGeneration === generation && results.every(result => result.status === 'fulfilled'))
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate' && appPath(url.pathname)) {
    event.respondWith((async () => {
      try {
        // The network first: a real redirect to the login page or an error is never replaced by the cached shell.
        return await fetch(request)
      } catch (error) {
        const cached = await caches.match(SHELL_PATH, { cacheName: CACHE_NAME })
        if (cached) return cached
        throw error
      }
    })())
    return
  }
  if (!staticAsset(url)) return
  event.respondWith((async () => {
    if (!await appClient(event.clientId)) return fetch(request)
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(url.href)
    if (cached) return cached
    const expectedGeneration = generation
    // Hashed public files never need cookies. Chunks loaded later (the card sheet, TipTap) are kept as they arrive.
    const response = await fetch(new Request(request, { credentials: 'omit' }))
    if (expectedGeneration === generation && safeStaticResponse(response)) {
      const copy = response.clone()
      event.waitUntil(cache.put(url.href, copy).catch(() => {}))
    }
    return response
  })())
})
