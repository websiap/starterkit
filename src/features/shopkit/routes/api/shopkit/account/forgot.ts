import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { accountAnswer, invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: Lupa Password. Mails a reset link; the same answer for a known or unknown email.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = await database(c.env).shopkitRequestReset(body.email, clientKey(c), new URL(c.req.url).origin)
  if ('ok' in result) mailDeliverSoon(c)
  return accountAnswer(c, result)
}
