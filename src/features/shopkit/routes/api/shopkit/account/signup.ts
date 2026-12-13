import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { accountAnswer, invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { database } from '@/server/db'
import { parseSignup } from '@/features/shopkit/customer'

// Public: Daftar. Signs the new customer in.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const parsed = parseSignup(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSignup(parsed.value, clientKey(c), new URL(c.req.url).origin)
  if ('token' in result) mailDeliverSoon(c)
  return accountAnswer(c, result, true)
}
