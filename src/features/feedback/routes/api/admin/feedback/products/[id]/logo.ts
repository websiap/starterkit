import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { LOGO_MAX_BYTES, checkLogo } from '@/features/brand/contract'
import { bad, idParam, invalidId, productMissing } from '@/features/feedback/http'

/** multipart/form-data with `file`: checked with the `brand` plugin's rules (PNG, JPG, or WebP by its bytes, 256 KB). */
export const upload = { maxSize: LOGO_MAX_BYTES + 64 * 1024 }

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const file = (await c.req.formData()).get('file')
  if (!(file instanceof File)) return bad(c, 'Permintaan tidak valid.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const checked = checkLogo(bytes)
  if ('error' in checked) return bad(c, checked.error)
  const saved = await database(c.env).feedbackSaveLogo(id, checked.type, bytes)
  return saved ? c.json(saved) : productMissing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return await database(c.env).feedbackRemoveLogo(id) ? c.json({ deleted: true }) : productMissing(c)
}
