import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { canPreview, eventMissing } from '@/features/event/http'
import { PUBLIC_EVENT_API_CACHE_CONTROL } from '@/features/event/cache'
import { database } from '@/server/db'

export const access = 'public'

/** A live event's public data and upcoming dates (a draft one for signed-in staff with `?pratinjau`). */
export const GET: Handler<Env> = async (c) => {
  const preview = await canPreview(c)
  const event = await database(c.env).eventPublic(c.req.param('slug') ?? '', preview)
  if (!event) return eventMissing(c)
  if (!preview) c.header('Cache-Control', PUBLIC_EVENT_API_CACHE_CONTROL)
  return c.json(event)
}
