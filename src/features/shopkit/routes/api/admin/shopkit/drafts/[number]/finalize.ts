import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { DRAFT_NUMBER, parseDraftFinalize } from '@/features/shopkit/draft'
import { invalidRequest, mailDeliverSoon, notFound, staffNotify } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Tetapkan Order: `{ email, phone, reduceStock, sendEmail }`; answers the new order's number. */
export const POST: Handler<Env> = async (c) => {
  const number = c.req.param('number') ?? ''
  if (!DRAFT_NUMBER.test(number)) return notFound(c, 'Draft')
  const body = await jsonInput(c)
  const parsed = parseDraftFinalize(body)
  if (!parsed) return invalidRequest(c)
  const result = await database(c.env).shopkitFinalizeDraft(c.get('user').id, number, parsed.value, staffNotify(c, body))
  if (!result) return notFound(c, 'Draft')
  if ('errors' in result) return c.json(result, 422)
  mailDeliverSoon(c)
  return c.json(result, 201)
}
