import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { serveMedia } from '@/features/mizwala/media-http'
import { screenHash } from '@/features/mizwala/screen-cookie'

export const access = 'public'

/** A file for a paired screen (its cookie), or for a signed-in admin (the preview on the Tampilan page). */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const db = database(c.env)
  let file = await db.mizwalaScreenMediaFile(await screenHash(c), id)
  if (!file) {
    const { user } = await db.authStatus(sessionToken(c))
    if (user?.role === 'admin' && !user.must_change_password) file = await db.mizwalaMediaFile(id)
  }
  return file ? serveMedia(c.env.MEDIA, file, c.req.raw) : c.json({ error: 'Media tidak ditemukan.' }, 404)
}
