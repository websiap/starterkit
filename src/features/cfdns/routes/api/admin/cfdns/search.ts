import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** `?q=`: records whose name or content contains it, across every account (from the snapshot). */
export const GET: Handler<Env> = async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  if (q.length < 2 || q.length > 200) return c.json({ error: 'Ketik 2–200 karakter.' }, 400)
  return c.json(await database(c.env).cfdnsSearch(q))
}
