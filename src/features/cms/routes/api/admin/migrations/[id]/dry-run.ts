import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/cms/entries/http'
import { migrationNotFound } from '@/features/cms/migrations/http'
import { database } from '@/server/db'

// The dry run of the draft's latest revision. Writes nothing; its token authorizes one activation of that state.
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const result = id ? await database(c.env).cmsDryRunMigration(id) : null
  if (!result) return migrationNotFound(c)
  return 'error' in result ? c.json({ error: result.error }, 409) : c.json(result)
}
