import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseId, parseServerName } from '@/features/servers/contract'
import { badId, badName, notFound, relayOf } from '@/features/servers/relay-client'

export const PATCH: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  const name = parseServerName(await jsonInput(c))
  if (!name) return badName(c)
  const server = await database(c.env).serversRename(id, name)
  return server ? c.json(server) : notFound(c)
}

/** Removes the server and its grants, and disconnects its agent (its secret is gone with the row). */
export const DELETE: Handler<Env> = async c => {
  const id = parseId(c.req.param('id'))
  if (id === null) return badId(c)
  if (!await database(c.env).serversDelete(id)) return notFound(c)
  await relayOf(c.env, id).disconnect()
  return c.json({ deleted: true })
}
