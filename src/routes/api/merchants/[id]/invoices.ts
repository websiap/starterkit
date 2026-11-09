import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseInvoiceInput } from '@/features/invoices/contract'
import { INVOICE_MESSAGES } from '@/features/invoices/http'
import { randomId } from '@/server/crypto'

/** GET: the merchant's invoices as a list page (q, sort, page, size, status). */
export const GET: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const page = id && await database(c.env).listInvoices(c.get('user').id, id, new URL(c.req.url).search)
  return page ? c.json(page) : merchantMissing(c)
}

/** POST {amount, label?}: a manual invoice. Same rules as the API; no callbacks; it gets a public pay link. */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  if (!id) return merchantMissing(c)
  const input = parseInvoiceInput(await jsonInput(c))
  if ('error' in input) return c.json({ error: INVOICE_MESSAGES[input.error] ?? 'Data tagihan tidak valid.' }, 400)
  if ('code' in input) return c.json({ error: INVOICE_MESSAGES[input.code], code: input.code }, 422)
  const db = database(c.env)
  const limited = await db.hitRateLimit(`manual-invoice:${c.get('user').id}`, Date.now(), 30)
  if (limited) return c.json({ error: `Terlalu banyak tagihan dalam semenit. Coba lagi dalam ${limited.retryAfter} detik.` }, 429)
  const result = await db.createManualInvoice(c.get('user').id, id, `inv-${randomId(12)}`, input)
  if (!result) return merchantMissing(c)
  if ('code' in result) return c.json({ error: INVOICE_MESSAGES[result.code], code: result.code }, 422)
  return c.json(result, 201)
}
