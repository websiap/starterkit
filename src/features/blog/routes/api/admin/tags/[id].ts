import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, parseTagInput } from '@/features/blog/contract'
import { badId, fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

const MISSING = 'Tag tidak ditemukan.'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const parsed = parseTagInput(await jsonBody(c))
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'tag', await database(c.env).blogSaveTag(parsed.input, id), MISSING)
}

/** Its posts stay, without the tag. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  return await database(c.env).blogDeleteTag(id) ? c.json({ deleted: true }) : c.json({ error: MISSING }, 404)
}
