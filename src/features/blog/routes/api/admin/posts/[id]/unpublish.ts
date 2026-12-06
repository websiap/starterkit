import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/blog/contract'
import { badId, fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

/** Returns a post to draft; it keeps its `published_at`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const body = await jsonBody(c)
  if (typeof body?.updated_at !== 'string') return fieldErrors(c, { updated_at: 'Kirim updated_at dari versi yang sedang dibuka.' })
  return writeResponse(c, 'post', await database(c.env).blogUnpublishPost(id, body.updated_at), 'Artikel tidak ditemukan.')
}
