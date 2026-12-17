import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseNotes, parseTags, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound, siteId } from '@/features/sites/http'

export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const site = id === null ? null : await database(c.env).sitesGet(actorOf(c), id)
  return site ? c.json(site) : notFound(c)
}

/** Hapus situs: the connector is told to forget its key when it can be reached; the site is removed either way. */
export const DELETE: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).sitesRemove(actorOf(c), id)
  return result ? c.json(result) : notFound(c)
}

/** Notes and tags (tags as "klien, toko" or a list). */
export const PATCH: Handler<Env> = async c => {
  const id = siteId(c)
  if (id === null) return notFound(c)
  const body = await jsonInput(c) as Record<string, unknown> | null
  const input: { notes?: string; tags?: string[] } = {}
  if (body?.notes !== undefined) {
    const notes = parseNotes(body.notes)
    if (notes === null) return c.json({ error: SITE_MESSAGES.badNotes }, 400)
    input.notes = notes
  }
  if (body?.tags !== undefined) {
    const tags = parseTags(body.tags)
    if (!tags) return c.json({ error: SITE_MESSAGES.badTags }, 400)
    input.tags = tags
  }
  const site = await database(c.env).sitesUpdate(actorOf(c), id, input)
  return site ? c.json(site) : notFound(c)
}
