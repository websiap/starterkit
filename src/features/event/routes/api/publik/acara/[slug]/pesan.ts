import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseReserve } from '@/features/event/contract'
import { allowed, bad, eventMissing, tooMany } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** Step 1: reserves the chosen tickets. Answers the order's code and secret token (the buyer's link). */
export const POST: Handler<Env> = async (c) => {
  if (!await allowed(c, 'reserve', 20, 10 * 60_000)) return tooMany(c)
  const input = parseReserve(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const result = await database(c.env).eventReserve(c.req.param('slug') ?? '', input)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result, 201) : eventMissing(c)
}
