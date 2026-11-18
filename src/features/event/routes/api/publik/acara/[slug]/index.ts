import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { canPreview, eventMissing } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** A live event's public data and upcoming dates (a draft one for signed-in staff with `?pratinjau`). */
export const GET: Handler<Env> = async (c) => {
  const event = await database(c.env).eventPublic(c.req.param('slug') ?? '', await canPreview(c))
  return event ? c.json(event) : eventMissing(c)
}
