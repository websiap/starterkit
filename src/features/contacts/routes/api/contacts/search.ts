import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?q=&kind=customer|vendor`: contacts for pickers and the command palette. */
export const GET: Handler<Env> = async (c) => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 100)
  const kind = c.req.query('kind')
  return c.json({ items: query ? await database(c.env).contactsSearch(query, kind === 'customer' || kind === 'vendor' ? kind : null) : [] })
}
