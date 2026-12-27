import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseRefundTarget } from '@/features/event/contract'
import { allowed, bad, orderKey, orderMissing, tooMany } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** The buyer says where a refund they wait for should go. Once, and never shown again here. */
export const PUT: Handler<Env> = async (c) => {
  if (!await allowed(c, 'refund', 15, 10 * 60_000)) return tooMany(c)
  const { code, token } = orderKey(c)
  const target = parseRefundTarget(await jsonInput(c))
  const db = database(c.env)
  if (typeof target === 'string') return await db.eventPublicOrder(code, token) ? bad(c, target) : orderMissing(c)
  const result = await db.eventSaveRefundTarget(code, token, target)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json({ saved: true }) : orderMissing(c)
}
