import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseId } from '@/features/servers/contract'
import { badId, relayOf } from '@/features/servers/relay-client'

/** Takes a member's root access away and closes their running sessions on the server. */
export const DELETE: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  const userId = parseId(c.req.param('userId'))
  if (id === null || userId === null) return badId(c)
  const result = await database(c.env).serversRevoke(c.get('user').id, id, userId)
  if (!result) return c.json({ error: 'Akses tidak ditemukan.' }, 404)
  const relay = relayOf(c.env, id)
  for (const sessionId of result.sessions) await relay.closeSession(sessionId)
  return c.json({ revoked: true, closed: result.sessions.length })
}
