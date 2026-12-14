import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { imageUpload, removeUnused, storeImage } from '@/features/event/media'
import { database } from '@/server/db'

export const upload = imageUpload

/** multipart `file`: the event's own ticket logo. The previous one is deleted once nothing uses it. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const stored = await storeImage(c)
  if ('error' in stored) return stored.error
  const result = await database(c.env).eventSetTicketLogo(id, stored.key)
  if (!result) { await c.env.FILES.delete(stored.key); return eventMissing(c) }
  await removeUnused(c, [result.old])
  return c.json({ key: stored.key }, 201)
}
