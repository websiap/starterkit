import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?q=`: bills, payments made, vendor credits, and expenses for the command palette. */
export const GET: Handler<Env> = async (c) => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 100)
  return c.json({ items: query ? await database(c.env).purchasesSearch(query) : [] })
}
