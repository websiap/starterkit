import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCartLines } from '@/features/shopkit/cart-pricing'
import { customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: the cart page of any visitor. It only reads (prices the browser's cart from the current rules and stock).
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const lines = parseCartLines(await jsonInput(c))
  if (!lines) return invalidRequest(c)
  return c.json(await database(c.env).shopkitStoreCart(lines, await customerHash(c)), 200, { 'Cache-Control': 'no-store' })
}
