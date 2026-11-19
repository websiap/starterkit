import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?q=&purpose=sell|buy`: items for pickers and the command palette. */
export const GET: Handler<Env> = async (c) => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 100)
  const purpose = c.req.query('purpose')
  return c.json({ items: query ? await database(c.env).itemsSearch(query, purpose === 'sell' || purpose === 'buy' ? purpose : null) : [] })
}
