import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?q=&purpose=sell|buy`: items for pickers and the command palette. An empty `q` lists the first few for a `purpose` (a picker just opened); without one it lists none. */
export const GET: Handler<Env> = async (c) => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 100)
  const purpose = c.req.query('purpose')
  const wanted = purpose === 'sell' || purpose === 'buy' ? purpose : null
  return c.json({ items: query || wanted ? await database(c.env).itemsSearch(query, wanted) : [] })
}
