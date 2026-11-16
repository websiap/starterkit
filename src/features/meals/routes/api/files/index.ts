import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { route } from '@/features/meals/http'
import { database } from '@/server/db'
import { isSupportedUpload, MAX_UPLOAD_BYTES } from '@/features/meals/contract'

export const GET: Handler<Env> = route(async (c) => c.json(await database(c.env).mealsListFiles(c.get('user').id)))

/** Writes take multipart/form-data up to 11 MB (the form around a file of at most MAX_UPLOAD_BYTES). */
export const upload = { maxSize: 11 * 1024 * 1024 }

/** multipart/form-data with a `file` field. The file's size and content type are checked here. */
export const POST: Handler<Env> = route(async (c) => {
  const form = await c.req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return c.json({ error: 'Kirim berkas pada field file.' }, 400)
  if (!isSupportedUpload(file.type)) return c.json({ error: `Jenis berkas ${file.type || 'tidak dikenal'} tidak didukung. Gunakan gambar atau teks.` }, 415)
  if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: 'Berkas lebih besar dari 10 MB.' }, 413)

  const userId = c.get('user').id
  const id = crypto.randomUUID()
  const storageKey = `${userId}/${id}/${file.name.replace(/[^\w.-]+/g, '_')}`
  await c.env.FILES.put(storageKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } })
  try {
    return c.json(await database(c.env).mealsCreateFile(userId, { id, name: file.name, contentType: file.type, sizeBytes: file.size, storageKey }), 201)
  } catch (error) {
    await c.env.FILES.delete(storageKey)
    throw error
  }
})
