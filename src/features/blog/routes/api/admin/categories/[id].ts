import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, parseCategoryInput } from '@/features/blog/contract'
import { badId, fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

const MISSING = 'Kategori tidak ditemukan.'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const parsed = parseCategoryInput(await jsonBody(c))
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'category', await database(c.env).blogSaveCategory(parsed.input, id), MISSING)
}

/** Its posts stay, uncategorized. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  return await database(c.env).blogDeleteCategory(id) ? c.json({ deleted: true }) : c.json({ error: MISSING }, 404)
}
