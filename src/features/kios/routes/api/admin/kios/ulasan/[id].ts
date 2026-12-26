import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idOf, invalidId } from '@/features/kios/http'
import { forgetStorefront } from '@/features/kios/public-cache'
import { readReviewChange, REVIEW_MESSAGES } from '@/features/kios/review'

/** Hides or shows a review, or replies to it: `{ hidden }`, `{ reply }`. Nothing else of it can be changed (TC-41). */
export const PATCH: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return invalidId(c)
  const change = readReviewChange(await jsonInput(c))
  if (!change.ok) return c.json({ error: change.error }, 422)
  const result = await database(c.env).kiosChangeReview(id, change.value)
  if (!result) return c.json({ error: REVIEW_MESSAGES.missing }, 404)
  forgetStorefront()
  return c.json(result)
}
