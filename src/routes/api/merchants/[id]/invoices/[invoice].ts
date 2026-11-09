import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { invoiceMissing, invoiceParam } from '@/features/invoices/http'
import { database } from '@/server/db'

/** GET: one invoice of the merchant, with its QRIS payload (dashboard detail). */
export const GET: Handler<Env> = async (c) => {
  const merchant = merchantParam(c)
  const invoice = invoiceParam(c)
  if (!merchant) return merchantMissing(c)
  const detail = invoice && await database(c.env).getInvoiceDetail(c.get('user').id, merchant, invoice)
  return detail ? c.json(detail) : invoiceMissing(c)
}
