import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { TYPE_ID } from '@/features/cms/content-types/contract'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const type = TYPE_ID.test(id) ? await database(c.env).cmsGetContentType(id) : null
  return type ? c.json(type) : c.json({ error: 'Tipe konten tidak ditemukan.' }, 404)
}
