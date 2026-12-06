import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, parsePublish } from '@/features/blog/contract'
import { badId, fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

/** Publishes now, at a later time (scheduled), or at an earlier one (back-dated). */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const parsed = parsePublish(await jsonBody(c))
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'post', await database(c.env).blogPublishPost(id, parsed.expected, parsed.publishedAt), 'Artikel tidak ditemukan.')
}
