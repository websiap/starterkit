import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { externalCaller, fail, ok } from '@/features/gb/external/http'

/** POST /api/v1/external/invoices/:id/cancel → the invoice; only a pending one changes to cancelled. */
export const POST: Handler<Env> = async (c) => {
  const caller = await externalCaller(c)
  if (caller instanceof Response) return caller
  const invoice = await database(c.env).gbCancelInvoice(caller.merchantId, c.req.param('id') ?? '')
  return invoice ? ok(c, invoice) : fail(c, 404, 'invoice_not_found')
}
