import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Privacy-friendly click counter (no IP or User-Agent stored) + 302 redirect. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  if (!code) return c.notFound()
  const targetUrl = await database(c.env).sapabotHitTrackedLink(code)
  if (!targetUrl) return c.notFound()
  return c.redirect(targetUrl, 302)
}
