import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '../../../../../http'
import { fileUpload, storeMessageFile } from '../../../../../uploads'

/** Multipart: `file`, and optionally `text` (caption), `replyToId`, `voice=1` (a voice note). */
export const upload = fileUpload

export const POST: Handler<Env> = c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Percakapan tidak ditemukan.' }, 404)
  return storeMessageFile(c, id)
}
