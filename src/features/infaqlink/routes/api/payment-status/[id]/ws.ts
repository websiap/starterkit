import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export const GET: Handler<Env> = c => {
  const url = new URL(c.req.url)
  url.searchParams.set('id', c.req.param('id')!)
  return database(c.env).fetch(new Request(url, c.req.raw))
}

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
