import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/blog/contract'
import { badId, fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

/** Sets the page to `published`. The body carries the `updated_at` the editor read. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const body = await jsonBody(c)
  if (typeof body?.updated_at !== 'string') return fieldErrors(c, { updated_at: 'Kirim updated_at dari versi yang sedang dibuka.' })
  return writeResponse(c, 'page', await database(c.env).blogSetPageStatus(id, body.updated_at, 'published'), 'Halaman tidak ditemukan.')
}
