import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// What the type form needs: the definition, its version, what is locked, and what the entries hold.
export const GET: Handler<Env> = async (c) => {
  const info = await database(c.env).cmsTypeInfo(c.req.param('id')!)
  return info ? c.json(info) : c.json({ error: 'Jenis konten tidak ditemukan.' }, 404)
}
