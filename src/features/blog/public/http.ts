// Worker-side helpers of the blog's public routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'

/** `?halaman=N`: 1 when absent, null when it is not a page number (the route answers 404). */
export function pageParam(c: Context<Env>): number | null {
  const value = c.req.query('halaman')
  if (value === undefined) return 1
  return /^[1-9]\d{0,5}$/.test(value) ? Number(value) : null
}

/** Short public cache headers (SPEC §2): pages 60 s, the feed and sitemap 300 s. */
export const publicCache = (c: Context<Env>, seconds = 60) => c.header('Cache-Control', `public, max-age=${seconds}`)
