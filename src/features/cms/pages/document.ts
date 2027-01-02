// The sitemap and the feed, cached like the pages: anonymous visitors get the copy kept in the isolate for at most 60
// seconds; a signed-in one gets what is there now.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { PAGE_CACHE, cachedPage, pageGeneration, storePage } from './cache'

/** A document listing a whole site is longer than a page; a site has two of them per address. */
const LENGTH = 2_000_000

/** `settings` is what the document takes from the settings: a change of it drops the kept copy. */
export async function cachedDocument(c: Context<Env>, type: string, settings: string, render: () => Promise<string>) {
  const answer = (body: string, maxAge: number) => c.body(body, 200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': `public, max-age=${maxAge}` })
  if (sessionToken(c) !== null) return c.body(await render(), 200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' })
  const url = new URL(c.req.url)
  const key = url.origin + url.pathname
  const kept = cachedPage(key, settings)
  if (kept) return answer(kept.html, kept.maxAge)
  const generation = pageGeneration()
  const body = await render()
  storePage(key, body, settings, generation, Date.now(), LENGTH)
  return answer(body, PAGE_CACHE.seconds)
}

/** Escapes the five XML entities (as usecase/blog does). */
export const xml = (text: string): string => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')
