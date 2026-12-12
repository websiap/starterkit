import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseMediaStart } from '@/features/mizwala/contract'
import { PART_SIZE, partCount } from '@/features/mizwala/lib/media'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaMedia())

/** `{ name, mime, size }`: reserves room and opens an R2 multipart upload. Answers the parts to send. */
export const POST: Handler<Env> = async (c) => {
  const input = parseMediaStart(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const db = database(c.env)
  const started = await db.mizwalaStartMedia(input)
  if ('error' in started) return c.json({ error: started.error }, started.status)
  try {
    const upload = await c.env.MEDIA.createMultipartUpload(started.key, { httpMetadata: { contentType: input.mime } })
    await db.mizwalaSetUploadId(started.id, upload.uploadId)
  } catch {
    await db.mizwalaDeleteMedia(started.id)
    return c.json({ error: 'Penyimpanan media tidak tersedia. Coba lagi.' }, 503)
  }
  return c.json({ id: started.id, partSize: PART_SIZE, parts: partCount(input.size) }, 201)
}
