import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCartLines } from '@/features/shopkit/cart-pricing'
import { customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: the checkout page's prices, shipping choices for the kecamatan, and payment methods. Reads only.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const lines = parseCartLines(body)
  const district = (body as { district?: unknown } | null)?.district
  if (!lines || (district !== null && district !== undefined && typeof district !== 'string')) return invalidRequest(c)
  return c.json(await database(c.env).shopkitCheckoutPreview(lines, typeof district === 'string' ? district.slice(0, 20) : null, await customerHash(c)), 200, { 'Cache-Control': 'no-store' })
}
