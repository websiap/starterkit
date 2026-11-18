import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { removeUnused } from '@/features/event/media'
import { database } from '@/server/db'

/** Removes the organizer's logo or cover with this key. */
export const DELETE: Handler<Env> = async (c) => {
  const key = c.req.param('key') ?? ''
  if (!await database(c.env).eventRemoveOrganizerImage(key)) return c.json({ error: 'Gambar tidak ditemukan.' }, 404)
  await removeUnused(c, [key])
  return c.json({ deleted: true })
}
