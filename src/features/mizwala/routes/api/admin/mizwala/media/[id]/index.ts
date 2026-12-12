import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Deletes a file no slide uses, or cancels an unfinished upload. */
export const DELETE: Handler<Env> = async (c) => {
  const result = await database(c.env).mizwalaDeleteMedia(c.req.param('id') ?? '')
  if (!result) return c.json({ error: 'Media tidak ditemukan.' }, 404)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  // The row is gone; a failure here leaves an orphan object in R2 (storage only), never a broken slide.
  if (result.uploadId) await c.env.MEDIA.resumeMultipartUpload(result.key, result.uploadId).abort().catch(() => {})
  else await c.env.MEDIA.delete(result.key).catch(() => {})
  return c.json(await database(c.env).mizwalaMedia())
}
