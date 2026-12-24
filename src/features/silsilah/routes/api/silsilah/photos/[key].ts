import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PHOTO_NAME, photoType } from '@/features/silsilah/photo-file'

/** A photo, by its content name. Needs a session. The name is a hash, so the answer never changes. */
export const GET: Handler<Env> = async (c) => {
  const name = c.req.param('key')
  if (!name || !PHOTO_NAME.test(name)) return c.json({ error: 'Foto tidak ditemukan.' }, 404)
  const bytes = await database(c.env).silsilahPhoto(`photos/${name}`)
  if (!bytes) return c.json({ error: 'Foto tidak ditemukan.' }, 404)
  return new Response(bytes, {
    headers: {
      'Content-Type': photoType(name.split('.')[1]!) ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
