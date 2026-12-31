import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The placements of one draft: `?id=<id>`. */
export const GET: Handler<Env> = async c => {
  const id = Number(c.req.query('id'))
  if (!Number.isSafeInteger(id) || id < 1) return c.json({ error: 'ID tidak valid.' }, 400)
  const draft = await database(c.env).jadwalDraft(id)
  return draft ? c.json(draft) : c.json({ error: 'Draf tidak ditemukan.' }, 404)
}
