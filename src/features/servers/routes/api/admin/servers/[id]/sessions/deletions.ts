import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, notFound, parseServerScope } from '@/features/servers/relay-client'

/** Admin-only list of immutable session history deletion records for a server (or deleted servers). */
export const GET: Handler<Env> = async c => {
  const scope = parseServerScope(c.req.param('id'))
  if (!scope.ok) return badId(c)
  const rows = await database(c.env).serversHistoryDeletions(scope.serverId)
  return rows ? c.json(rows) : notFound(c)
}
