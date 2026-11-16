import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { INVOICE_ID } from '@/features/gb/invoices/contract'
import { qrPng } from '@/features/gb/qr-png'

/** GET /bayar/:id/qr.png — the invoice's dynamic QRIS as a PNG, while it can still be paid. */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const invoice = INVOICE_ID.test(id) ? await database(c.env).gbFindPublicInvoice(id) : null
  // Only a pending invoice shows its code: paying an expired or cancelled one would never be matched.
  if (!invoice || invoice.status !== 'pending') return c.notFound()
  return c.body(await qrPng(invoice.qr_payload), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' })
}
