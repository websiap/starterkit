import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { buyerHash, idOf } from '@/features/kios/http'

/**
 * A digital product's uploaded file, streamed from R2 through the Worker: only for a buyer session whose email has a
 * paid order with that product; anything else is 404 (SPEC 11, TC-19). Never cached.
 */
export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const file = id === null ? null : await database(c.env).kiosBuyerFile(await buyerHash(c), id)
  const object = file ? await c.env.FILES.get(file.key) : null
  if (!file || !object) return c.text('Tidak ditemukan.', 404, { 'Cache-Control': 'no-store' })
  const ascii = file.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return new Response(object.body, { headers: {
    'Content-Type': 'application/octet-stream', 'Content-Length': String(object.size), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  } })
}
