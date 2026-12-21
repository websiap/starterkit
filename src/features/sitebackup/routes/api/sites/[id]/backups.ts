import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** A site's backups (the Backup tab). */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id && await database(c.env).sitebackupSite(actorOf(c), id)
  return result ? c.json(result) : notFound(c)
}

/** Backup sekarang: queues the first step (202); `{ error }` (409) when it cannot start. */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id && await database(c.env).sitebackupStart(actorOf(c), id)
  if (!result) return notFound(c)
  // A Backup has an `error` field too: tell them apart by `id`.
  return 'id' in result ? c.json(result, 202) : c.json({ error: result.error }, 409)
}
