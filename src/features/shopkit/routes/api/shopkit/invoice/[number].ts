import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public with the order's secret (`?s=`), as in the invoice link the buyer gets.
export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const invoice = await database(c.env).shopkitStoreInvoice(c.req.param('number') ?? '', c.req.query('s') ?? '')
  return invoice ? c.json(invoice, 200, { 'Cache-Control': 'no-store' }) : notFound(c, 'Pesanan')
}
