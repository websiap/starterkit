import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { publicFileHeaders } from '@/features/donations/files'

// The public media route (DESIGN §6): serves a public bucket object at its immutable /api/media/ key, cacheable
// anywhere. The record decides what may be served — a private key, an unknown key and a deleted asset answer 404
// here, never the bytes; private files have their own authorized routes.
export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const asset = await database(c.env).donationsMediaAsset(c.req.path)
  if (asset === null || 'error' in asset) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const object = await c.env.PUBLIC_FILES.get(asset.key)
  if (!object) return c.json({ error: 'Tidak ditemukan.' }, 404)
  return c.body(object.body, 200, publicFileHeaders(asset.type, asset.size))
}
