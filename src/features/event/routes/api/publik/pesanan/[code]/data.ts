import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseDetails } from '@/features/event/contract'
import { bad, orderKey, orderMissing } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** Step 2: the buyer's details and one attendee per ticket. */
export const PUT: Handler<Env> = async (c) => {
  const { code, token } = orderKey(c)
  const db = database(c.env)
  const order = await db.eventPublicOrder(code, token)
  if (!order) return orderMissing(c)
  const input = parseDetails(await jsonInput(c), order.slots.length)
  if (typeof input === 'string') return bad(c, input)
  const result = await db.eventSubmitDetails(code, token, input, new URL(c.req.url).origin)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : orderMissing(c)
}
