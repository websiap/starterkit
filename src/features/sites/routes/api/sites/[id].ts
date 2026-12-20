import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseClientId, parseLoginUser, parseNotes, parseTags, SITE_MESSAGES } from '@/features/sites/contract'
import type { SiteChanges } from '@/features/sites/server'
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

/** Notes, tags (as "klien, toko" or a list), the WP Admin user (`login_user`, one of the site's administrators), and `client_id` (null for none). */
export const PATCH: Handler<Env> = async c => {
  const id = siteId(c)
  if (id === null) return notFound(c)
  const body = await jsonInput(c) as Record<string, unknown> | null
  const input: SiteChanges = {}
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
  if (body?.login_user !== undefined) {
    const user = parseLoginUser(body.login_user)
    if (!user) return c.json({ error: SITE_MESSAGES.notAdmin }, 400)
    input.login_user = user
  }
  if (body?.client_id !== undefined) {
    const client = parseClientId(body.client_id)
    if (client === undefined) return c.json({ error: SITE_MESSAGES.noClient }, 400)
    input.client_id = client
  }
  const site = await database(c.env).sitesUpdate(actorOf(c), id, input)
  if (!site) return notFound(c)
  return 'id' in site ? c.json(site) : c.json(site, 400)
}
