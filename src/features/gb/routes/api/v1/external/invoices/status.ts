import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { INVOICE_RULES } from '@/features/gb/invoices/contract'
import { externalCaller, fail, ok } from '@/features/gb/external/http'

/** GET /api/v1/external/invoices/status?ids=a,b (up to 50) → statuses in the order of ids. */
export const GET: Handler<Env> = async (c) => {
  const caller = await externalCaller(c)
  if (caller instanceof Response) return caller
  const ids = (c.req.query('ids') ?? '').split(',').map(id => id.trim()).filter(Boolean)
  if (!ids.length) return fail(c, 400, 'ids_required')
  if (ids.length > INVOICE_RULES.batchMax) return fail(c, 400, 'too_many_ids')
  return ok(c, await database(c.env).gbInvoiceStatuses(caller.merchantId, ids))
}
