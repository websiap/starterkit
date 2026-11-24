import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, idParam, invalidId, respond } from '@/features/silsilah/http'
import { PHOTO_MAX_BYTES, photoName, photoType, sniffPhoto } from '@/features/silsilah/photo-file'

/** Multipart writes (the maximum is the envelope; the photo itself may be 512 KB). */
export const upload = { maxSize: 600_000 }

/** Sets the profile photo: `multipart/form-data` with a `file` field of JPEG, PNG, or WebP bytes. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return invalidId(c)
  const actor = actorOf(c)
  const db = database(c.env)
  if (!(await db.silsilahMyAccess(actor)).canEdit) return c.json({ error: 'Kamu hanya bisa melihat silsilah ini.' }, 403)
  const file = (await c.req.formData().catch(() => null))?.get('file')
  if (!(file instanceof File)) return c.json({ error: 'Pilih berkas foto.' }, 400)
  if (file.size > PHOTO_MAX_BYTES) return c.json({ error: 'Foto terlalu besar (maksimal 512 KB).' }, 413)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const extension = sniffPhoto(bytes)
  if (!extension) return c.json({ error: 'Foto harus berupa JPEG, PNG, atau WebP.' }, 415)
  const key = `photos/${await photoName(bytes, extension)}`
  await c.env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: photoType(extension) } })
  const result = await db.silsilahSetPhoto(actor, id, key)
  // The person vanished, or the write failed: do not leave an object nobody uses.
  const unused = 'error' in result ? await db.silsilahUnusedPhoto(key) : result.orphanKey
  if (unused) await c.env.PHOTOS.delete(unused)
  return respond(c, 'error' in result ? result : { ...result, orphanKey: undefined })
}
