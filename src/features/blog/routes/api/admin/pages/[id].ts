import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/blog/contract'
import { badId, fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { parsePageInput } from '@/features/blog/pages/contract'
import { RESERVED_SEGMENTS } from '@/features/blog/pages/routes'
import { database } from '@/server/db'

const MISSING = 'Halaman tidak ditemukan.'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const page = await database(c.env).blogGetPage(id)
  return page ? c.json(page) : c.json({ error: MISSING }, 404)
}

/** Saves a page. The body carries the `updated_at` the editor read. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const body = await jsonBody(c)
  if (typeof body?.updated_at !== 'string') return fieldErrors(c, { updated_at: 'Kirim updated_at dari versi yang sedang dibuka.' })
  const parsed = parsePageInput(body)
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'page', await database(c.env).blogSavePage(parsed.input, id, body.updated_at, RESERVED_SEGMENTS), MISSING)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  return await database(c.env).blogDeletePage(id) ? c.json({ deleted: true }) : c.json({ error: MISSING }, 404)
}
