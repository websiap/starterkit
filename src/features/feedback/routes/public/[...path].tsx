import type { FallbackRoute } from '@/server/types'

/** A portal path with a trailing slash (`/p/kasir-belugro/`, as printed in install guides) goes to its address without it. */
export const GET: FallbackRoute['GET'] = async (c) => {
  const path = c.req.path
  if (!/^\/p\/[a-z0-9-]+(\/[^/]+)*\/$/.test(path)) return null
  const query = new URL(c.req.url).search
  return c.redirect(path.slice(0, -1) + query, 301)
}
