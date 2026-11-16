import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { INVOICE_ID } from '@/features/gb/invoices/contract'

/** GET /bayar/:id/status — what the pay page polls: {status, paid_at}. */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const invoice = INVOICE_ID.test(id) ? await database(c.env).gbFindPublicInvoice(id) : null
  if (!invoice) return c.json({ error: 'Tagihan tidak ditemukan.' }, 404)
  c.header('Cache-Control', 'no-store')
  return c.json({ status: invoice.status, paid_at: invoice.paid_at })
}
