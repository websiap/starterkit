import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { idParam, invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Update a redemption window. */
export const PUT: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const id = idParam(c)
  if (!id) return notFound(c, 'Jadwal')
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = await db.shopkitSaveRewardWindow(body, id)
  if (!result) return notFound(c, 'Jadwal')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

/** Delete a redemption window (409 when it has requests). */
export const DELETE: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const id = idParam(c)
  const result = id ? await db.shopkitDeleteRewardWindow(id) : null
  if (!result) return notFound(c, 'Jadwal')
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}
