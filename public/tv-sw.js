/* Mizwala TV service worker (docs/mizwala/SPEC.md). Registered by /tv with scope /tv, so it serves only the TV page.
 * It keeps the /tv shell (only when the page carries the marker from src/project/head.tsx: it holds no account data)
 * and hashed production assets, so a TV that restarts with no network starts again. Pattern: usecase/catatbareng's
 * public/sw.js. Nothing under /api is ever cached. */
const CACHE_PREFIX = 'mizwala-tv-'
const CACHE_NAME = `${CACHE_PREFIX}v1`
const SHELL_PATH = '/tv'
const SHELL_MARKER = 'name="mizwala-shell" content="tv"'
const NETWORK_TIMEOUT_MS = 5000

const shellPath = path => path === SHELL_PATH
// Hashed build files, and the logo by version (`/brand/logo?v=3`: a new upload gets a new version).
const staticAsset = url => url.origin === self.location.origin && ((!url.search &&
  /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|ttf|png|jpe?g|webp|avif|svg|ico|mp3|mp4)$/.test(url.pathname))
  || (/^\/brand\/logo(?:-dark)?$/.test(url.pathname) && /^\?v=\d+$/.test(url.search)))
const safeResponse = response => response.ok && !response.redirected && response.type !== 'opaque' && response.headers.get('Vary') !== '*'

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(value => { clearTimeout(timer); resolve(value) }, error => { clearTimeout(timer); reject(error) })
  })
}

/** Keeps a shell response only when it is the marked TV page. */
async function keepShell(response) {
  if (!response.ok || response.redirected || !response.headers.get('Content-Type')?.includes('text/html')) return
  if (!(await response.clone().text()).includes(SHELL_MARKER)) return
  const cache = await caches.open(CACHE_NAME)
  await cache.put(SHELL_PATH, response)
}

async function cacheAsset(url) {
  if (!staticAsset(url)) return
  const cache = await caches.open(CACHE_NAME)
  if (await cache.match(url.href)) return
  const response = await fetch(url.href, { credentials: 'omit', redirect: 'error' })
  if (!safeResponse(response)) throw new Error('Unsafe or unavailable asset.')
  await cache.put(url.href, response)
}

// The page loads before the worker controls it, so it sends the URLs it already fetched; they are kept here.
self.addEventListener('message', event => {
  if (event.data?.type !== 'MIZWALA_WARM') return
  if (!event.source?.url || new URL(event.source.url).origin !== self.location.origin) return
  event.waitUntil((async () => {
    const assets = Array.isArray(event.data.assets) ? event.data.assets.filter(value => typeof value === 'string').slice(0, 200) : []
    const results = await Promise.allSettled([
      fetch(SHELL_PATH, { cache: 'no-store', credentials: 'same-origin' }).then(keepShell),
      ...assets.map(value => { try { return cacheAsset(new URL(value, self.location.origin)) } catch { return Promise.resolve() } }),
    ])
    event.ports[0]?.postMessage({ ok: results.every(result => result.status === 'fulfilled') })
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate' && shellPath(url.pathname)) {
    event.respondWith((async () => {
      try {
        const response = await withTimeout(fetch(request), NETWORK_TIMEOUT_MS)
        event.waitUntil(keepShell(response.clone()).catch(() => {}))
        return response
      } catch (error) {
        const cached = await caches.match(SHELL_PATH, { cacheName: CACHE_NAME })
        if (cached) return cached
        throw error
      }
    })())
    return
  }
  if (/^\/api\/tv\/media\/[a-f0-9]{24}$/.test(url.pathname)) {
    event.respondWith(mediaResponse(request))
    return
  }
  if (!staticAsset(url)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(url.href)
    if (cached) return cached
    const response = await fetch(new Request(request, { credentials: 'omit' }))
    if (safeResponse(response)) await cache.put(url.href, response.clone())
    return response
  })())
})

// Media the page downloaded (src/features/mizwala/tv/media-cache.ts). A video asks for byte ranges: they are cut from
// the cached file, so playback works offline. A file not cached yet goes to the network.
const MEDIA_CACHE = 'mizwala-media'
async function mediaResponse(request) {
  const cached = await caches.match(request.url, { cacheName: MEDIA_CACHE })
  if (!cached) return fetch(request)
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '')
  if (!range) return cached
  const blob = await cached.blob()
  const size = blob.size
  let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  if (!range[1] && !range[2] || start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  return new Response(blob.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',
    'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes',
  } })
}
