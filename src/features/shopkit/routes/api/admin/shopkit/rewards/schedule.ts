import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Read redemption schedule mode, yearly max, and windows. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  return c.json(await db.shopkitRewardSchedule())
}

/** Save redemption schedule mode and yearly max. */
export const PUT: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = await db.shopkitSaveRewardSchedule(body, c.get('user').id)
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}
