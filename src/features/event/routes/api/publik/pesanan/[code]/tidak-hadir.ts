import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseRefundTarget } from '@/features/event/contract'
import { allowed, bad, orderKey, orderMissing, tooMany } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** "Tidak bisa hadir": the buyer ends an order whose date moved. `{ target }` says where the money goes, when any does. */
export const POST: Handler<Env> = async (c) => {
  if (!await allowed(c, 'refund', 15, 10 * 60_000)) return tooMany(c)
  const { code, token } = orderKey(c)
  const body = await jsonInput(c)
  const target = body?.target == null ? null : parseRefundTarget(body.target)
  const db = database(c.env)
  // Without the token, a wrong form answers like a missing order too.
  if (typeof target === 'string') return await db.eventPublicOrder(code, token) ? bad(c, target) : orderMissing(c)
  const result = await db.eventDeclineOrder(code, token, target, new URL(c.req.url).origin)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : orderMissing(c)
}
