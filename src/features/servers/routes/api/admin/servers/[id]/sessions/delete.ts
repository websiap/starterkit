import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput, sessionToken } from '@/features/auth/http'
import { parseHistoryDeleteRange } from '@/features/servers/contract'
import { badId, notFound, parseServerScope } from '@/features/servers/relay-client'

const badRange = (c: Parameters<Handler<Env>>[0]) =>
  c.json({ error: 'Pilih rentang hapus yang valid: semua, 7, 30, atau 90 hari.' }, 400)

/** Exact server-side count of sessions matching a bulk deletion range (and active sessions that would be skipped). */
export const GET: Handler<Env> = async c => {
  const scope = parseServerScope(c.req.param('id'))
  if (!scope.ok) return badId(c)
  const range = parseHistoryDeleteRange(c.req.query('range'))
  if (range === null) return badRange(c)
  const preview = await database(c.env).serversPreviewDeleteHistory(scope.serverId, range)
  return preview ? c.json(preview) : notFound(c)
}

/** Admin-only bulk deletion of finished session history. Requires recent `srv_reauth`. */
export const POST: Handler<Env> = async c => {
  const scope = parseServerScope(c.req.param('id'))
  if (!scope.ok) return badId(c)
  const range = parseHistoryDeleteRange((await jsonInput(c))?.range)
  if (range === null) return badRange(c)
  const result = await database(c.env).serversDeleteHistory(sessionToken(c), c.get('user').id, scope.serverId, range)
  if ('error' in result) return c.json({ error: result.error, ...(result.code ? { code: result.code } : {}) }, result.status as 403)
  return c.json(result)
}
