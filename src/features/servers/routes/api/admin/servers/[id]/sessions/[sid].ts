import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { parseId } from '@/features/servers/contract'
import { badId, parseServerScope } from '@/features/servers/relay-client'

/** Admin-only: deletes one finished session (and queues its R2 recording chunks). Requires recent `srv_reauth`. */
export const DELETE: Handler<Env> = async c => {
  const scope = parseServerScope(c.req.param('id'))
  const sessionId = parseId(c.req.param('sid'))
  if (!scope.ok || sessionId === null) return badId(c)
  const result = await database(c.env).serversDeleteSession(sessionToken(c), c.get('user').id, scope.serverId, sessionId)
  if ('error' in result) return c.json({ error: result.error, ...(result.code ? { code: result.code } : {}) }, result.status as 403)
  return c.json(result)
}
