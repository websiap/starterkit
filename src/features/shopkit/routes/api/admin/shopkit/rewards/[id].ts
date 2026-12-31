import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { idParam, invalidRequest, notFound } from '@/features/shopkit/http'
import { removeUnused } from '@/features/shopkit/media'
import { parseRewardPayload } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

/** Update an existing reward (`seenStock` is required). Never changes position. */
export const PUT: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const id = idParam(c)
  if (!id) return notFound(c, 'Hadiah')
  const parsed = parseRewardPayload(await jsonInput(c), { requireSeenStock: true })
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitSaveReward(parsed.value, id)
  if (!result) return notFound(c, 'Hadiah')
  if ('errors' in result) return c.json(result, 422)
  if ('status' in result) return c.json({ error: result.error }, result.status)
  await removeUnused(c.env, result.unusedImages)
  return c.json({ id: result.id })
}

/** Delete a reward (409 when it has redemption requests; hide instead). Removes unused image from R2. */
export const DELETE: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const id = idParam(c)
  const result = id ? await db.shopkitDeleteReward(id) : null
  if (!result) return notFound(c, 'Hadiah')
  if ('error' in result) return c.json({ error: result.error }, result.status)
  await removeUnused(c.env, result.unusedImages)
  return c.json({ ok: true })
}
