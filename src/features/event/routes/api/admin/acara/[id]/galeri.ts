import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { imageUpload, storeImage } from '@/features/event/media'
import { database } from '@/server/db'

export const upload = imageUpload

/** multipart `file`: one more gallery photo, at the end. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const stored = await storeImage(c)
  if ('error' in stored) return stored.error
  const result = await database(c.env).eventAddGalleryImage(id, stored.key)
  if (result !== true) await c.env.FILES.delete(stored.key)
  if (result === null) return eventMissing(c)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return c.json({ key: stored.key }, 201)
}
