import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { BUYER_MESSAGES, readBuyerEmail } from '@/features/kios/buyer'
import { deliverMailSoon } from '@/features/kios/http'

// Public: anyone may ask for a code; the answer never says whether the email has orders (TC-17).
export const access = 'public'

/** "Kirim kode": `{ email }`. */
export const POST: Handler<Env> = async (c) => {
  const email = readBuyerEmail((await jsonInput(c))?.email)
  if (!email) return c.json({ error: BUYER_MESSAGES.email }, 422)
  const result = await database(c.env).kiosBuyerRequestCode(email, clientKey(c))
  if (!result.ok) return c.json({ error: result.error }, result.status)
  deliverMailSoon(c)
  return c.json(result.value)
}
