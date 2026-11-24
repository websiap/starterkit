// The service worker for offline reading, as text: the route `routes/public/silsilah-sw.js.tsx` serves it from `/silsilah-sw.js`.
// It keeps the app shell, the built assets, the last tree and person pages, and photos, so a family can read the tree
// without a connection. Writes are never cached or queued: offline, the pages are read-only.
// Everything it keeps is removed when the page asks (on sign-out), because the data is the family's.
export const WORKER_VERSION = 'v1'

export const OFFLINE_WORKER = `
const SHELL = 'silsilah-shell-${WORKER_VERSION}'
const DATA = 'silsilah-data-${WORKER_VERSION}'
const PHOTOS = 'silsilah-photos-${WORKER_VERSION}'
const SHELL_KEY = new Request('/__silsilah_shell__')
const DATA_PATHS = ['/api/silsilah/tree', '/api/silsilah/people', '/api/silsilah/access', '/api/silsilah/export']

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('silsilah-') && ![SHELL, DATA, PHOTOS].includes(key)) await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('message', (event) => {
  if (event.data === 'clear') event.waitUntil((async () => { for (const key of await caches.keys()) if (key.startsWith('silsilah-')) await caches.delete(key) })())
})

const offline = () => new Response(JSON.stringify({ error: 'Tidak ada sambungan, dan data ini belum pernah dimuat.' }), { status: 503, headers: { 'Content-Type': 'application/json' } })

async function cacheFirst(request, name) {
  const cache = await caches.open(name)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.status === 200) await cache.put(request, response.clone())
  return response
}

async function networkFirst(request, name, key) {
  const cache = await caches.open(name)
  try {
    const response = await fetch(request)
    // A 304 to a conditional request means the kept copy is the current one: hand it over as it is, with its ETag.
    if (response.status === 304) return (await cache.match(key || request, { ignoreVary: true })) || response
    if (response.status === 200) await cache.put(key || request, response.clone())
    return response
  } catch {
    return (await cache.match(key || request, { ignoreVary: true })) || (key ? Response.error() : offline())
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || request.headers.get('Upgrade') === 'websocket') return
  if (url.pathname.startsWith('/assets/')) return event.respondWith(cacheFirst(request, SHELL))
  if (url.pathname.startsWith('/api/silsilah/photos/')) return event.respondWith(cacheFirst(request, PHOTOS))
  if (DATA_PATHS.some((path) => url.pathname === path || url.pathname.startsWith(path + '/'))) return event.respondWith(networkFirst(request, DATA))
  if (request.mode === 'navigate' && (url.pathname === '/app' || url.pathname.startsWith('/app/'))) return event.respondWith(networkFirst(request, SHELL, SHELL_KEY))
})
`
