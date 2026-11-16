import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseInvoiceInput } from '@/features/gb/invoices/contract'
import { externalCaller, fail, ok } from '@/features/gb/external/http'
import { randomId } from '@/features/gb/crypto'

/** POST /api/v1/external/invoices {amount, label?} → 201 with the QRIS payload to show the payer. */
export const POST: Handler<Env> = async (c) => {
  const caller = await externalCaller(c)
  if (caller instanceof Response) return caller
  let body: unknown
  try { body = JSON.parse(caller.body || '{}') } catch { return fail(c, 400, 'invalid_json') }
  const input = parseInvoiceInput(body)
  if ('error' in input) return fail(c, 400, input.error)
  if ('code' in input) return fail(c, 422, input.code, { code: input.code })
  const result = await database(c.env).gbCreateInvoice(caller.merchantId, `inv-${randomId(12)}`, input, Date.now())
  if ('code' in result) return fail(c, 422, result.code, { code: result.code })
  return ok(c, result, 201)
}
