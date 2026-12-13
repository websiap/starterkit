import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { linkId } from '@/features/pintaslink/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async c => {
  const id = linkId(c)
  const stats = id === null ? null : await database(c.env).pintaslinkStats(id, c.req.query('from') ?? null, c.req.query('to') ?? null)
  return stats ? c.json(stats) : c.json({ error: 'Link tidak ditemukan.' }, 404)
}
