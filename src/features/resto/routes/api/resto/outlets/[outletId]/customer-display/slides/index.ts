import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { SLIDE_MAX_BYTES } from '@/features/resto/contract'
import { badId, ids, reply } from '@/features/resto/http'

export const upload = { maxSize: SLIDE_MAX_BYTES + 64 * 1024 }

/** Uploads a promo slide image (multipart/form-data field `file`). Supervisors and company admins. */
export const POST: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const form = await c.req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return c.json({ error: 'Pilih file gambar terlebih dahulu.' }, 400)
  const bytes = new Uint8Array(await file.arrayBuffer())
  return reply(c, await database(c.env).restoAddDisplaySlide(c.get('user').id, p.outletId, bytes), 201)
}
