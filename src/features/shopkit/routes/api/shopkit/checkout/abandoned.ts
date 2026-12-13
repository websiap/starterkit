import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { parseAbandoned } from '@/features/shopkit/abandoned-cart'
import { customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: the checkout page records a checkout in progress (Checkout Tertinggal) once the buyer gave an email or phone.
export const access = 'public'

/** `{ token?, email, name, phone, lines }` → `{ token }` to send again with later changes and with the order. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseAbandoned(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitRecordAbandoned(parsed.value, clientKey(c), await customerHash(c), new URL(c.req.url).origin)
  return 'limited' in result ? c.json({ error: result.limited }, 429) : c.json(result)
}
