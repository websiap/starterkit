import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/cms/entries/http'
import { database } from '@/server/db'

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  return id && await database(c.env).cmsDeleteBinding(id) ? c.json({ deleted: true }) : c.json({ error: 'Binding tidak ditemukan.' }, 404)
}
