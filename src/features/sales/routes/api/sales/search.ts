import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?q=`: invoices, estimates, receipts, payments, and credit notes for the command palette. */
export const GET: Handler<Env> = async (c) => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 100)
  return c.json({ items: query ? await database(c.env).salesSearch(query) : [] })
}
