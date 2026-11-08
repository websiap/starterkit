import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { database } from '@/server/db'

/** GET: the merchant's invoices as a list page (q, sort, page, size, status). */
export const GET: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const page = id && await database(c.env).listInvoices(c.get('user').id, id, new URL(c.req.url).search)
  return page ? c.json(page) : merchantMissing(c)
}
