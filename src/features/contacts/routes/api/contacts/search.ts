import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?q=&kind=customer|vendor`: contacts for pickers and the command palette. An empty `q` lists the first few of a `kind` (a picker just opened); without a kind it lists none. */
export const GET: Handler<Env> = async (c) => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 100)
  const kind = c.req.query('kind')
  const wanted = kind === 'customer' || kind === 'vendor' ? kind : null
  return c.json({ items: query || wanted ? await database(c.env).contactsSearch(query, wanted) : [] })
}
