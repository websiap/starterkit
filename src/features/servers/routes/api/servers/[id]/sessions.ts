import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { DELETED_SERVERS, parseId } from '@/features/servers/contract'
import { badId, notFound, relayOf } from '@/features/servers/relay-client'

/**
 * Step one of opening a terminal: checks access, the password confirmation, and that the agent is online, then
 * records a pending session. Answers `{ id }`; the page opens /api/servers/:id/terminal?session=<id> within a minute.
 */
export const POST: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const { id: userId, role } = c.get('user')
  const db = database(c.env)
  if (!await db.serversGet({ id: userId, role }, id)) return notFound(c)
  if (!(await relayOf(c.env, id).status()).connected) return c.json({ error: 'Server sedang offline: agent tidak tersambung.' }, 409)
  const result = await db.serversCreateSession(sessionToken(c), { id: userId, role }, id)
  if ('error' in result) return c.json({ error: result.error, ...(result.code ? { code: result.code } : {}) }, result.status as 403)
  return c.json(result, 201)
}

/**
 * The server's session history, newest first: everyone's for an admin, the user's own for a member. An admin may ask
 * for `deleted` instead of an id: the sessions of deleted servers.
 */
export const GET: Handler<Env> = async c => {
  const { id: userId, role } = c.get('user')
  const db = database(c.env)
  if (role === 'admin' && c.req.param('id') === DELETED_SERVERS) return c.json(await db.serversDeletedHistory())
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  if (!await db.serversGet({ id: userId, role }, id)) return notFound(c)
  return c.json(await db.serversHistory({ id: userId, role }, id))
}
