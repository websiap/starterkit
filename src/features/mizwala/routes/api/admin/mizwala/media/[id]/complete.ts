import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseParts } from '@/features/mizwala/contract'
import { partCount } from '@/features/mizwala/lib/media'

/** `{ parts: [{ part, etag }] }`: every part once. Completes the R2 upload and checks the stored size. */
export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const db = database(c.env)
  const pending = await db.mizwalaPendingUpload(id)
  if (!pending) return c.json({ error: 'Unggahan tidak ditemukan atau sudah selesai.' }, 404)
  const parts = parseParts(await jsonInput(c))
  if (!parts) return c.json({ error: 'Daftar bagian tidak valid.' }, 400)
  const total = partCount(pending.size)
  const missing = Array.from({ length: total }, (_, i) => i + 1).filter(n => !parts.some(p => p.part === n))
  if (missing.length || parts.length !== total) return c.json({ error: missing.length ? `Bagian belum terunggah: ${missing.slice(0, 10).join(', ')}.` : 'Ada bagian yang dikirim dua kali.' }, 400)
  const sorted = [...parts].sort((a, b) => a.part - b.part).map(p => ({ partNumber: p.part, etag: p.etag }))
  try {
    await c.env.MEDIA.resumeMultipartUpload(pending.key, pending.uploadId).complete(sorted)
  } catch {
    return c.json({ error: 'Gagal menyatukan file. Unggah ulang.' }, 400)
  }
  const stored = await c.env.MEDIA.head(pending.key)
  if (!stored || stored.size !== pending.size) {
    await c.env.MEDIA.delete(pending.key)
    await db.mizwalaDeleteMedia(id)
    return c.json({ error: 'Ukuran file tidak sesuai. Unggah ulang.' }, 400)
  }
  await db.mizwalaFinishMedia(id)
  return c.json(await db.mizwalaMedia())
}
