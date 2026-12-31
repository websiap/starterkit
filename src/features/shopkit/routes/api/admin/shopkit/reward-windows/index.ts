import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Create a redemption window. */
export const POST: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = await db.shopkitSaveRewardWindow(body, null)
  if (!result) return notFound(c, 'Jadwal')
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
