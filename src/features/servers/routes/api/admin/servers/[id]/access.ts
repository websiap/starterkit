import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseId } from '@/features/servers/contract'
import { badId, notFound } from '@/features/servers/relay-client'

/** Members with access to the server, and the log of changes. */
export const GET: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const access = await database(c.env).serversAccess(id)
  return access ? c.json(access) : notFound(c)
}

/** Gives a member access: `{ user_id, mode: 'account', linux_user }` or `{ user_id, mode: 'root' }`. */
export const POST: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const result = await database(c.env).serversGrant(c.get('user').id, id, await jsonInput(c))
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201)
}
