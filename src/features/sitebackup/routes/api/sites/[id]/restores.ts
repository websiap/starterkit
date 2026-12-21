import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'
import { BACKUP_MESSAGES } from '@/features/sitebackup/contract'

/**
 * Pulihkan: `{ backup, scope: 'both' | 'db' | 'files', confirm }`, where `confirm` is the site's address typed by the
 * admin. Starts the backup made first (202); `{ error }`: 400 for a wrong
 * address or backup, 409 when it cannot start now.
 */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const body = await c.req.json().catch(() => null)
  const result = id && await database(c.env).sitebackupRestore(actorOf(c), id, body)
  if (!result) return notFound(c)
  // A Restore has an `error` field too: tell them apart by `id`.
  if ('id' in result) return c.json(result, 202)
  const bad = result.error === BACKUP_MESSAGES.badRestore || result.error === BACKUP_MESSAGES.badConfirm
  return c.json({ error: result.error }, bad ? 400 : 409)
}
