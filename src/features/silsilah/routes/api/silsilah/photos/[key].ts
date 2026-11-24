import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { PHOTO_NAME, photoType } from '@/features/silsilah/photo-file'

/** A photo, by its content name. Needs a session. The name is a hash, so the answer never changes. */
export const GET: Handler<Env> = async (c) => {
  const name = c.req.param('key')
  if (!name || !PHOTO_NAME.test(name)) return c.json({ error: 'Foto tidak ditemukan.' }, 404)
  const object = await c.env.PHOTOS.get(`photos/${name}`)
  if (!object) return c.json({ error: 'Foto tidak ditemukan.' }, 404)
  return new Response(object.body, {
    headers: {
      'Content-Type': photoType(name.split('.')[1]!) ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
