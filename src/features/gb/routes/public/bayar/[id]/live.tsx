import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { INVOICE_ID } from '@/features/gb/invoices/contract'
import { invoiceTag, liveRequest } from '@/features/gb/live/server'

/** GET /bayar/:id/live (WebSocket): the status of this one manual invoice, for its public pay page. */
export const GET: Handler<Env> = async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  const id = c.req.param('id') ?? ''
  const invoice = INVOICE_ID.test(id) ? await database(c.env).gbFindPublicInvoice(id) : null
  if (!invoice) return c.json({ error: 'Tagihan tidak ditemukan.' }, 404)
  return database(c.env).fetch(liveRequest(c.req.url, [invoiceTag(id)]))
}
