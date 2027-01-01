import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { MEDIA_MAX_BYTES, cleanFileName, sniffImage } from '@/features/cms/media/contract'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const upload = { maxSize: MEDIA_MAX_BYTES + 64 * 1024 }

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cmsListMedia(new URL(c.req.url).search))

// multipart/form-data with one `file`. The bytes go to R2 first, then the record; a failed record removes the bytes.
export const POST = changesPages(async (c) => {
  const body = await c.req.parseBody().catch(() => null)
  const file = body?.file
  if (!(file instanceof File)) return c.json({ error: 'Pilih berkas gambar.' }, 400)
  if (file.size > MEDIA_MAX_BYTES) return c.json({ error: 'Gambar paling besar 5 MB.' }, 413)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const contentType = sniffImage(bytes)
  if (!contentType || !bytes.length) return c.json({ error: 'Berkas harus gambar JPEG, PNG, WebP, GIF, atau AVIF.' }, 415)
  const key = `media/${crypto.randomUUID()}`
  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType } })
  try {
    const object = { key, contentType, fileName: cleanFileName(file.name), size: bytes.length }
    const { id } = await database(c.env).cmsCreateMedia(object, c.get('user').id)
    return c.json(await database(c.env).cmsGetMedia(id), 201)
  } catch (error) {
    await c.env.MEDIA.delete(key)
    throw error
  }
})
