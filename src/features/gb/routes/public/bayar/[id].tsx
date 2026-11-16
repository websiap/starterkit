import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { INVOICE_ID } from '@/features/gb/invoices/contract'
import { PayPage } from '@/features/gb/invoices/public/PayPage'

/** GET /bayar/:id — the pay page of a dashboard invoice. API invoices have none (404). */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const invoice = INVOICE_ID.test(id) ? await database(c.env).gbFindPublicInvoice(id) : null
  if (!invoice) return c.notFound()
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex')
  const { qr_payload: _, ...visible } = invoice
  return c.render(<PayPage invoice={visible} />)
}
