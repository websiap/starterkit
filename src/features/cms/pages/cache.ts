// A short cache, in the Worker isolate, of the anonymous pages served by route bindings (docs/cms/SPEC.md §7.1). A CMS
// write drops it in the isolate that made it; other isolates serve a page for at most `seconds` more. The plugin also
// drops it when the Durable Object starts. Only successful bound pages go in: no 404, no error, no preview, and no page
// for a signed-in visitor.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** `length` is the longest page kept, in characters; with `pages` it bounds the memory the cache may hold. */
export const PAGE_CACHE = { seconds: 60, pages: 100, length: 100_000 }

type Page = { html: string; settings: string; expires: number }
const pages = new Map<string, Page>()
let generation = 0

export function clearPageCache() {
  pages.clear()
  generation += 1
}

/** Read before rendering: a page rendered across a clear may hold the old content, so `storePage` refuses it. */
export const pageGeneration = () => generation

/** The page kept for `key`, rendered with these public settings, and the seconds it may still be used. */
export function cachedPage(key: string, settings: string, now = Date.now()): { html: string; maxAge: number } | null {
  const page = pages.get(key)
  if (!page || page.settings !== settings) return null
  const maxAge = Math.floor((page.expires - now) / 1000)
  if (maxAge > 0) return { html: page.html, maxAge }
  pages.delete(key)
  return null
}

export function storePage(key: string, html: string, settings: string, renderedAt: number, now = Date.now(), length = PAGE_CACHE.length) {
  if (renderedAt !== generation || html.length > length) return
  pages.delete(key)
  // A Map keeps insertion order: the first key is the oldest page.
  if (pages.size >= PAGE_CACHE.pages) pages.delete(pages.keys().next().value!)
  pages.set(key, { html, settings, expires: now + PAGE_CACHE.seconds * 1000 })
}

/**
 * Every CMS admin route that writes is wrapped in this (caching.test.ts checks): the pages are dropped once it has
 * answered, also when it failed half way.
 */
export function changesPages(handler: Handler<Env>): Handler<Env> {
  const wrapped: Handler<Env> = async (c, next) => {
    try {
      return await handler(c, next)
    } finally {
      clearPageCache()
    }
  }
  return Object.assign(wrapped, { changesPages: true })
}
