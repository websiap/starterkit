import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { ALT_ERROR, cleanAlt, MEDIA_MAX_BYTES, SIZE_ERROR } from '@/features/blog/media/contract'
import { storeImage } from '@/features/blog/media/http'
import { fieldErrors } from '@/features/blog/http'
import { database } from '@/server/db'

export const upload = { maxSize: MEDIA_MAX_BYTES + 64 * 1024 }

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).blogListMedia(new URL(c.req.url).search))

/** multipart/form-data with one `file` and its `alt` text. */
export const POST: Handler<Env> = async (c) => {
  const body = await c.req.parseBody().catch(() => null)
  const file = body?.file
  if (!(file instanceof File)) return c.json({ error: 'Pilih berkas gambar.' }, 400)
  const alt = cleanAlt(body?.alt)
  if (alt === null) return fieldErrors(c, { alt: ALT_ERROR })
  if (file.size > MEDIA_MAX_BYTES) return c.json({ error: SIZE_ERROR }, 413)
  const stored = await storeImage(c.env, new Uint8Array(await file.arrayBuffer()), file.name, alt, c.get('user').id)
  return 'error' in stored ? c.json({ error: stored.error }, stored.status) : c.json(stored.item, 201)
}
