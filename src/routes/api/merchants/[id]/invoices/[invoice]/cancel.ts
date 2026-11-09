import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { invoiceMissing, invoiceParam } from '@/features/invoices/http'
import { database } from '@/server/db'

/** POST: cancels a pending invoice. Any other status is returned unchanged. */
export const POST: Handler<Env> = async (c) => {
  const merchant = merchantParam(c)
  const invoice = invoiceParam(c)
  if (!merchant) return merchantMissing(c)
  const detail = invoice && await database(c.env).cancelOwnInvoice(c.get('user').id, merchant, invoice)
  return detail ? c.json(detail) : invoiceMissing(c)
}
