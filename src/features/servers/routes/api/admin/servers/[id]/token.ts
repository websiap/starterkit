import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseId } from '@/features/servers/contract'
import { badId, enrollToken, notFound } from '@/features/servers/relay-client'

/** A new install command for an existing server (reinstall, or the first token expired). Replaces an unused one. */
export const POST: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const token = await enrollToken(c)
  const server = await database(c.env).serversNewToken(id, token.hash, token.expiresAt)
  return server ? c.json(token.ticket(server)) : notFound(c)
}
