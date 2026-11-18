import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/event/http'
import { removeUnused } from '@/features/event/media'
import { database } from '@/server/db'

/** Removes an image from the event (its cover, or a gallery photo); the file goes once nothing uses it. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const key = c.req.param('key') ?? ''
  if (!await database(c.env).eventRemoveImage(id, key)) return c.json({ error: 'Gambar tidak ditemukan.' }, 404)
  await removeUnused(c, [key])
  return c.json({ deleted: true })
}
