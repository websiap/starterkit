// The TV's media files (docs/mizwala/SPEC.md, "Sync"): every file a snapshot lists is downloaded into Cache Storage
// before the TV switches to that snapshot, so it never shows half old, half new. The service worker answers media
// requests from this cache, ranges included, so videos play offline. Files no longer listed are deleted after a switch.
import type { ManifestItem } from '../contract'

export const MEDIA_CACHE = 'mizwala-media' // not under the worker's `mizwala-tv-` prefix: a new worker keeps it
export const mediaUrl = (id: string) => `/api/tv/media/${id}`
const absolute = (id: string) => new URL(mediaUrl(id), location.origin).href

/** Downloads what is missing. Throws when a file cannot be fetched or stored whole (the old snapshot stays). */
export async function cacheMedia(items: ManifestItem[], onProgress?: (done: number, total: number) => void): Promise<void> {
  if (!items.length || !('caches' in window)) return
  const cache = await caches.open(MEDIA_CACHE)
  let done = 0
  for (const item of items) {
    const cached = await cache.match(absolute(item.id))
    if (!cached || Number(cached.headers.get('Content-Length')) !== item.size) {
      const response = await fetch(mediaUrl(item.id), { cache: 'no-store' })
      if (response.status !== 200 || Number(response.headers.get('Content-Length')) !== item.size) throw new Error(`media ${item.id}: ${response.status}`)
      await cache.put(absolute(item.id), response) // streams to disk; rejects if the download breaks off
    }
    onProgress?.(++done, items.length)
  }
}

/** Deletes cached files the shown snapshot no longer lists. */
export async function pruneMedia(items: ManifestItem[]): Promise<void> {
  if (!('caches' in window)) return
  const keep = new Set(items.map(item => absolute(item.id)))
  const cache = await caches.open(MEDIA_CACHE)
  for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request)
}
