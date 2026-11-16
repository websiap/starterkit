/* Only the identity-free /app shell and observed, immutable production assets belong here. */
const CACHE_PREFIX = 'catatbareng-shell-'
const CACHE_NAME = `${CACHE_PREFIX}v1`
const SHELL_PATH = '/app'
let generation = 0

const appPath = path => path === '/app' || path.startsWith('/app/')
const staticAsset = url => url.origin === self.location.origin && !url.search &&
  /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|ttf|png|jpe?g|webp|avif|svg|ico)$/.test(url.pathname) &&
  !/^\/assets\/(?:admin|auth)[-.]/i.test(url.pathname)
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
  const response = await fetch(url.href, { credentials: 'omit', cache: 'no-cache', redirect: 'error' })
  if (expectedGeneration !== generation) return
  if (!safeStaticResponse(response)) throw new Error('Unsafe or unavailable production asset.')
  const cache = await caches.open(CACHE_NAME)
  if (expectedGeneration === generation) await cache.put(url.href, response)
}

self.addEventListener('message', event => {
  if (event.data?.type === 'CATATBARENG_CLEAR_SHELL') {
    event.waitUntil((async () => {
      if (!event.source?.url || new URL(event.source.url).origin !== self.location.origin) return
      generation++
      await Promise.all((await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX)).map(key => caches.delete(key)))
      event.ports[0]?.postMessage({ ok: true })
    })())
    return
  }
  if (event.data?.type !== 'CATATBARENG_WARM_SHELL') return
  event.waitUntil((async () => {
    const client = await appClient(event.source?.id)
    if (!client) { event.ports[0]?.postMessage({ ok: false }); return }
    const expectedGeneration = generation
    const response = await fetch(SHELL_PATH, { cache: 'no-store', redirect: 'follow', credentials: 'same-origin' })
    // The shell's explicit marker (src/project/head.tsx) guarantees this exception to no-store contains no identity or private data.
    if (!response.ok || response.redirected || !response.headers.get('Content-Type')?.includes('text/html') ||
      !(await response.clone().text()).includes('<meta name="catatbareng-shell" content="app"') || expectedGeneration !== generation) {
      event.ports[0]?.postMessage({ ok: false })
      return
    }
    const cache = await caches.open(CACHE_NAME)
    if (expectedGeneration !== generation) return
    await cache.put(SHELL_PATH, response)
    const assets = Array.isArray(event.data.assets) ? event.data.assets.filter(value => typeof value === 'string').slice(0, 200) : []
    // First installation occurs after scripts loaded; warm only the URLs the authenticated app observed.
    const results = await Promise.allSettled(assets.map(value => {
      try { return cacheAsset(new URL(value, self.location.origin), expectedGeneration) } catch { return Promise.resolve() }
    }))
    event.ports[0]?.postMessage({ ok: expectedGeneration === generation && results.every(result => result.status === 'fulfilled') })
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
        // Never replace real authorization redirects/errors with cached content.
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
    // Hashed public files never receive cookies. Nothing under API/admin/auth/src is intercepted.
    const response = await fetch(new Request(request, { credentials: 'omit' }))
    if (expectedGeneration === generation && safeStaticResponse(response)) await cache.put(url.href, response.clone())
    return response
  })())
})
