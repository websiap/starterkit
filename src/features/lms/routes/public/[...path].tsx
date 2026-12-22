import type { FallbackRoute } from '@/server/types'

/** A course or lesson address with a trailing slash (links shared from the old site) goes to the address without it. */
export const GET: FallbackRoute['GET'] = (c) => {
  const path = /^(\/courses(?:\/[^/]+)+)\/+$/.exec(c.req.path)?.[1]
  return path ? c.redirect(path + new URL(c.req.url).search, 301) : null
}
