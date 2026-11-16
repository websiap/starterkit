import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/gb/merchants/http'
import { invoiceMissing, invoiceParam } from '@/features/gb/invoices/http'
import { database } from '@/server/db'

/** GET: one invoice of the merchant, with its QRIS payload (dashboard detail). */
export const GET: Handler<Env> = async (c) => {
  const merchant = merchantParam(c)
  const invoice = invoiceParam(c)
  if (!merchant) return merchantMissing(c)
  const detail = invoice && await database(c.env).gbGetInvoiceDetail(merchant, invoice)
  return detail ? c.json(detail) : invoiceMissing(c)
}
