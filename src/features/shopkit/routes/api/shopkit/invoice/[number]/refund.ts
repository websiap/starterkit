import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { buyerAnswer } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: Minta Refund with a reason, for whoever holds the invoice link.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { secret?: unknown; reason?: unknown } | null
  const secret = typeof body?.secret === 'string' ? body.secret : ''
  const reason = typeof body?.reason === 'string' ? body.reason.slice(0, 2000) : ''
  return buyerAnswer(c, await database(c.env).shopkitRequestRefund(c.req.param('number') ?? '', secret, reason, clientKey(c)))
}
