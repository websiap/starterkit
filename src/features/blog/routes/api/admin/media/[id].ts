import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/blog/contract'
import { ALT_ERROR, cleanAlt } from '@/features/blog/media/contract'
import { badId, fieldErrors, jsonBody } from '@/features/blog/http'
import { database } from '@/server/db'

const MISSING = { error: 'Gambar tidak ditemukan.' }

/** One image with the posts and pages that use it. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const item = await database(c.env).blogGetMedia(id)
  return item ? c.json(item) : c.json(MISSING, 404)
}

/** Changes the alt text. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const alt = cleanAlt((await jsonBody(c))?.alt)
  if (alt === null) return fieldErrors(c, { alt: ALT_ERROR })
  const item = await database(c.env).blogSetMediaAlt(id, alt)
  return item ? c.json(item) : c.json(MISSING, 404)
}

/** Refused while a post or page uses it, in any status. The record goes first, then the bytes. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return badId(c)
  const result = await database(c.env).blogDeleteMedia(id)
  if (!result) return c.json(MISSING, 404)
  if ('inUse' in result) return c.json({ error: 'Gambar ini masih dipakai. Lepaskan dari artikel atau halaman itu dulu.', usedBy: result.inUse }, 409)
  await c.env.MEDIA.delete(result.key)
  return c.json({ deleted: true })
}
