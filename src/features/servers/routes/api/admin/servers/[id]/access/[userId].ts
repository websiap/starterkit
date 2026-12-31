import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseId } from '@/features/servers/contract'
import { badId } from '@/features/servers/relay-client'

/** Changes a member's Linux account on the server and closes their running/resumable sessions there. */
export const PATCH: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  const userId = parseId(c.req.param('userId'))
  if (id === null || userId === null) return badId(c)
  const result = await database(c.env).serversChangeGrant(c.get('user').id, id, userId, await jsonInput(c))
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}

/** Takes a member's access away and closes their running sessions on the server. */
export const DELETE: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  const userId = parseId(c.req.param('userId'))
  if (id === null || userId === null) return badId(c)
  const result = await database(c.env).serversRevoke(c.get('user').id, id, userId)
  if (!result) return c.json({ error: 'Akses tidak ditemukan.' }, 404)
  return c.json({ revoked: true, closed: result.closed })
}
