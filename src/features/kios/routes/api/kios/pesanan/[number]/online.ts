import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { orderAnswer, originOf } from '@/features/kios/http'

// Public: Pembayaran Online, for whoever holds the order's link (`secret` in the body).
export const access = 'public'

/** `{ secret }` answers Duitku's payment page (`url`); `{ secret, check: true }` asks Duitku whether it was paid (`settled`). */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const secret = typeof body?.secret === 'string' ? body.secret : ''
  const db = database(c.env), number = c.req.param('number') ?? ''
  if (body?.check === true) return orderAnswer(c, await db.kiosCheckOnline(number, secret, clientKey(c)))
  return orderAnswer(c, await db.kiosStartOnline(number, secret, clientKey(c), originOf(c)))
}
