import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

// What the type form needs: the definition, its version, what is locked, and what the entries hold.
export const GET: Handler<Env> = async (c) => {
  const info = await database(c.env).cmsTypeInfo(c.req.param('id')!)
  return info ? c.json(info) : c.json({ error: 'Jenis konten tidak ditemukan.' }, 404)
}

// Deletes the type with its pages and history, or names every reason it cannot be.
export const DELETE = changesPages(async (c) => {
  const result = await database(c.env).cmsDeleteType(c.req.param('id')!)
  if (!result) return c.json({ error: 'Jenis konten tidak ditemukan.' }, 404)
  return 'deleted' in result ? c.json(result) : c.json({ error: result.blocked.join(' '), reasons: result.blocked }, 409)
})
