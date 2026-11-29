import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { TYPE_ID } from '@/features/cms/content-types/contract'
import { database } from '@/server/db'

// The active definition as a file to download; importing it again changes nothing.
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const type = TYPE_ID.test(id) ? await database(c.env).cmsGetContentType(id) : null
  if (!type) return c.json({ error: 'Tipe konten tidak ditemukan.' }, 404)
  return new Response(`${JSON.stringify(type.definition, null, 2)}\n`, {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${type.id}.json"`, 'Cache-Control': 'no-store' },
  })
}
