import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export const GET: Handler<Env> = async c => {
  const link = await database(c.env).infaqlinkGetLink(c.req.param('id')!)
  return !link || !link.active ? c.json({ error: 'Not Found' }, 404) : c.json({ id: link.id, title: link.title, link: link.url })
}

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
