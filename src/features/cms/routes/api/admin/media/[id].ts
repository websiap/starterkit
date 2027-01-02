import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/cms/entries/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

const notFound = { error: 'Media tidak ditemukan.' }

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const item = id ? await database(c.env).cmsGetMedia(id) : null
  return item ? c.json(item) : c.json(notFound, 404)
}

// Refused while a draft or published revision uses it. The record goes first, then the bytes.
export const DELETE = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  const result = id ? await database(c.env).cmsDeleteMedia(id) : null
  if (!result) return c.json(notFound, 404)
  if ('inUse' in result) return c.json({ error: `Gambar ini masih dipakai. Ganti gambarnya di konten yang memakainya dulu. Dipakai di ${result.named}.`, usedBy: result.inUse }, 409)
  await c.env.MEDIA.delete(result.key)
  return c.json({ deleted: true })
})
