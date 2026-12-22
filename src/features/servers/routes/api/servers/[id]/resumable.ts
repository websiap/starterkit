import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { parseId } from '@/features/servers/contract'
import { badId, notFound, relayOf } from '@/features/servers/relay-client'

/** Running terminals of this login session on the server, for the terminal page to offer before it opens a new one. */
export const GET: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const { id: userId, role } = c.get('user')
  const allowed = await database(c.env).serversResumeLogin(sessionToken(c), { id: userId, role }, id)
  if (!allowed) return notFound(c)
  return c.json(await relayOf(c.env, id).resumable(allowed.login))
}
