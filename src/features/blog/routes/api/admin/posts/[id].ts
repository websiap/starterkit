import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, parsePostInput } from '@/features/blog/contract'
import { badId, fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

const MISSING = 'Artikel tidak ditemukan.'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const post = await database(c.env).blogGetPost(id)
  return post ? c.json(post) : c.json({ error: MISSING }, 404)
}

/** Saves a post. The body carries the `updated_at` the editor read. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const body = await jsonBody(c)
  if (typeof body?.updated_at !== 'string') return fieldErrors(c, { updated_at: 'Kirim updated_at dari versi yang sedang dibuka.' })
  const parsed = parsePostInput(body)
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'post', await database(c.env).blogSavePost(parsed.input, id, body.updated_at), MISSING)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  return await database(c.env).blogDeletePost(id) ? c.json({ deleted: true }) : c.json({ error: MISSING }, 404)
}
