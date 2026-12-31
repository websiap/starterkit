import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The whole state of a term: `?term=<id>`, or the active one. */
export const GET: Handler<Env> = async c => {
  const text = c.req.query('term'), term = text ? Number(text) : null
  if (term !== null && !Number.isSafeInteger(term)) return c.json({ error: 'ID tidak valid.' }, 400)
  const state = await database(c.env).jadwalState(term)
  return state ? c.json(state) : c.json({ error: 'Semester tidak ditemukan.' }, 404)
}
