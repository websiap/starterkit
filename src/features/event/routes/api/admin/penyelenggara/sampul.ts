import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { imageUpload, removeUnused, storeImage } from '@/features/event/media'
import { database } from '@/server/db'

export const upload = imageUpload

/** multipart `file`: the organizer's new sampul. The previous one is deleted once nothing uses it. */
export const POST: Handler<Env> = async (c) => {
  const stored = await storeImage(c)
  if ('error' in stored) return stored.error
  const { old } = await database(c.env).eventSetOrganizerImage('cover', stored.key)
  await removeUnused(c, [old])
  return c.json({ key: stored.key }, 201)
}
