import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PART_SIZE, partCount, partLength } from '@/features/mizwala/lib/media'

/** multipart/form-data: `part` (1-based) and `file`, exactly the part's length. Answers the part's R2 etag. */
export const upload = { maxSize: PART_SIZE + 64 * 1024 }

export const POST: Handler<Env> = async (c) => {
  const pending = await database(c.env).mizwalaPendingUpload(c.req.param('id') ?? '')
  if (!pending) return c.json({ error: 'Unggahan tidak ditemukan atau sudah selesai.' }, 404)
  const form = await c.req.formData()
  const part = Number(form.get('part'))
  const file = form.get('file')
  if (!Number.isInteger(part) || part < 1 || part > partCount(pending.size) || !(file instanceof File)) return c.json({ error: 'Bagian unggahan tidak valid.' }, 400)
  if (file.size !== partLength(pending.size, part)) return c.json({ error: `Bagian ${part} harus ${partLength(pending.size, part)} byte.` }, 400)
  const uploaded = await c.env.MEDIA.resumeMultipartUpload(pending.key, pending.uploadId).uploadPart(part, await file.arrayBuffer())
  return c.json({ part, etag: uploaded.etag })
}
