import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { parseRewardPayload } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

/** List all rewards (visible and hidden). Hidden (404) while points are off. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  return c.json(await db.shopkitListRewards())
}

/** Create a reward. */
export const POST: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const parsed = parseRewardPayload(await jsonInput(c), { requireSeenStock: false })
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitSaveReward(parsed.value, null)
  if (!result) return notFound(c, 'Hadiah')
  if ('errors' in result) return c.json(result, 422)
  if ('status' in result) return c.json({ error: result.error }, result.status)
  return c.json(result, 201)
}
