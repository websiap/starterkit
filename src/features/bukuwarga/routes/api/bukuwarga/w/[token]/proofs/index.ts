import type { Handler } from 'hono'
import { SESSION_ENDED } from '@/features/bukuwarga/contract'
import { PHOTO_UPLOAD, withPhoto } from '@/features/bukuwarga/file-store'
import { reply } from '@/features/bukuwarga/http'
import { houseSession } from '@/features/bukuwarga/resident-http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const access = 'public'
export const upload = PHOTO_UPLOAD

/** multipart: `photo`, and `data` as JSON `{ items, total, transferDate, note? }` (SPEC 7). */
export const POST: Handler<Env> = async (c) => {
  const form = await c.req.formData().catch(() => null), session = await houseSession(c)
  let data: unknown = null
  try { data = JSON.parse(String(form?.get('data'))) } catch { return c.json({ error: 'Isi permintaan tidak valid.' }, 400) }
  // Before the photo is stored: a caller without a session writes nothing to the bucket.
  if (!session || !await database(c.env).bukuwargaHouseView(c.req.param('token')!, session)) return reply(c, SESSION_ENDED)
  return reply(c, await withPhoto(c, form?.get('photo'), file => database(c.env).bukuwargaProofSend(c.req.param('token')!, session, data, file)), 201)
}
