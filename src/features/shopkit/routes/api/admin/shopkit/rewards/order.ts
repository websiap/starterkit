import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { parseRewardsOrder } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

/** Reorder rewards by id list. */
export const POST: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const parsed = parseRewardsOrder(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitOrderRewards(parsed.value.ids)
  if ('errors' in result) return c.json(result, 422)
  if ('status' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
