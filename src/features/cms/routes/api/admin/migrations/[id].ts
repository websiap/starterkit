import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { expectedRevision, idParam, missingRevision } from '@/features/cms/entries/http'
import { migrationNotFound, migrationResponse } from '@/features/cms/migrations/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const migration = id ? await database(c.env).cmsGetMigration(id) : null
  return migration ? c.json(migration) : migrationNotFound(c)
}

// Saves a new draft revision: { expectedRevision, document }.
export const PUT = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  if (!id) return migrationNotFound(c)
  const request = await expectedRevision(c)
  if (!request) return missingRevision(c)
  return migrationResponse(c, await database(c.env).cmsSaveMigrationDraft(id, request.body.document, request.expected, c.get('user').id))
})

export const DELETE = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  const result = id ? await database(c.env).cmsDeleteMigration(id) : null
  if (!result) return migrationNotFound(c)
  return 'error' in result ? c.json({ error: result.error }, 409) : c.json(result)
})
