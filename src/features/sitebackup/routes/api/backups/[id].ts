import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf } from '@/features/sites/http'
import { BACKUP_MESSAGES } from '@/features/sitebackup/contract'

/** Hapus backup: the row now, its files at the retention run that follows. */
export const DELETE: Handler<Env> = async c => {
  const result = await database(c.env).sitebackupDelete(actorOf(c), c.req.param('id') ?? '')
  if (!result) return c.json({ error: BACKUP_MESSAGES.notFound }, 404)
  return 'error' in result ? c.json({ error: result.error }, 409) : c.json(result)
}
