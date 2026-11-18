import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { allowed, eventMissing, tooMany } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** `?kode=X`: whether a promo code works for this event now, and what it does. Limited per IP against guessing. */
export const GET: Handler<Env> = async (c) => {
  if (!await allowed(c, 'promo', 30, 15 * 60_000)) return tooMany(c)
  const result = await database(c.env).eventPublicPromo(c.req.param('slug') ?? '', (c.req.query('kode') ?? '').slice(0, 40))
  if (result === null) return eventMissing(c)
  return typeof result === 'string' ? c.json({ error: result }, 404) : c.json(result)
}
