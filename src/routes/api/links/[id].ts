import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export const GET: Handler<Env> = async c => {
  const link = await database(c.env).getLink(c.req.param('id')!)
  return !link || !link.active ? c.json({ error: 'Not Found' }, 404) : c.json({ id: link.id, title: link.title, link: link.url })
}
