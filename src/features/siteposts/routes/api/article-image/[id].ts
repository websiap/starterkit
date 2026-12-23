import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { routeId, sha256 } from '@/features/sites/http'
import { articleNotFound } from '@/features/siteposts/http'

/**
 * The image of an article on its way to a site, fetched by that site's connector (no session) with the send's one-time token in
 * the header `X-Jagawp-Token`, so it stays out of logs of addresses. 404 for anything else, and once the send is over.
 */
export const GET: Handler<Env> = async c => {
  const id = routeId(c), token = c.req.header('X-Jagawp-Token') ?? ''
  const data = id === null || !/^[a-f0-9]{64}$/.test(token) ? null : await database(c.env).sitepostsImageForSite(id, await sha256(token))
  return data ? c.body(data, 200, { 'Content-Type': 'image/jpeg' }) : articleNotFound(c)
}
