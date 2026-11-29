import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/cms/entries/http'
import { mediaResponse } from '@/features/cms/media/http'
import { database } from '@/server/db'

// Any media, draft-only included, for administrators. Never cached.
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const object = id ? await database(c.env).cmsAdminMediaObject(id) : null
  const response = object ? await mediaResponse(c, object, 'no-store') : null
  return response ?? c.json({ error: 'Media tidak ditemukan.' }, 404)
}
