import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const items = await database(c.env).sapabotListConvs({
    q: c.req.query('q'),
    filter: c.req.query('f'),
    channel: c.req.query('channel'),
  })
  return c.json({ items })
}
