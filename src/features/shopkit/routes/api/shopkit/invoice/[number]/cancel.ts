import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { buyerAnswer } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: Batalkan Pesanan, for whoever holds the invoice link (`secret` in the body).
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { secret?: unknown } | null
  const secret = typeof body?.secret === 'string' ? body.secret : ''
  return buyerAnswer(c, await database(c.env).shopkitCancelOrder(c.req.param('number') ?? '', secret, clientKey(c)))
}
