import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { serveMedia } from '@/features/mizwala/media-http'

/** The file, for the admin's library and preview. */
export const GET: Handler<Env> = async (c) => {
  const file = await database(c.env).mizwalaMediaFile(c.req.param('id') ?? '')
  return file ? serveMedia(c.env.MEDIA, file, c.req.raw) : c.json({ error: 'Media tidak ditemukan.' }, 404)
}
