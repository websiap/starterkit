import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { BUYER_MESSAGES, readBuyerCode, readBuyerEmail } from '@/features/kios/buyer'
import { buyerCookie } from '@/features/kios/http'

// Public: a buyer signs in with the emailed code (TC-18).
export const access = 'public'

/** "Masuk": `{ email, code }`; sets the buyer's session cookie. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const email = readBuyerEmail(body?.email), code = readBuyerCode(body?.code)
  if (!email) return c.json({ error: BUYER_MESSAGES.email }, 422)
  if (!code) return c.json({ error: BUYER_MESSAGES.code }, 401)
  const result = await database(c.env).kiosBuyerSignIn(email, code, clientKey(c))
  if (!result.ok) return c.json({ error: result.error }, result.status)
  buyerCookie(c, result.token)
  return c.json({ ok: true })
}
