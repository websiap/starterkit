// Lightweight Service Worker for SebarAyat:
// Cache-first for immutable Quran JSON (/data/*) and visited QCF v2 fonts (*.woff2).
const CACHE_NAME = 'sebarayat-v1'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  const isQuranData = url.origin === self.location.origin && url.pathname.startsWith('/data/')
  const isQcfFont = url.pathname.endsWith('.woff2') && /\/p\d+\.woff2$/.test(url.pathname)

  if (!isQuranData && !isQcfFont) return

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const hit = await cache.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok || res.type === 'opaque') {
        cache.put(req, res.clone()).catch(() => {})
      }
      return res
    }),
  )
})
