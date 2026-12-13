import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseDiscount } from '@/features/shopkit/discount-form'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Daftar Diskon: search, sort, paging. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListDiscounts(new URL(c.req.url).search))

export const POST: Handler<Env> = async (c) => {
  const parsed = parseDiscount(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveDiscount(parsed.value, null))!
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
