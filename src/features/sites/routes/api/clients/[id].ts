import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseClientInput, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, clientNotFound, routeId } from '@/features/sites/http'

/** Ubah klien: the whole client again. */
export const PUT: Handler<Env> = async c => {
  const id = routeId(c)
  const input = parseClientInput(await jsonInput(c))
  if (!input) return c.json({ error: SITE_MESSAGES.badClient }, 400)
  const client = id === null ? null : await database(c.env).sitesClientChange(actorOf(c), id, input)
  return client ? c.json(client) : clientNotFound(c)
}

/** Hapus klien. Its sites stay, without a client (TC-33). */
export const DELETE: Handler<Env> = async c => {
  const id = routeId(c)
  const result = id === null ? null : await database(c.env).sitesClientRemove(actorOf(c), id)
  return result ? c.json(result) : clientNotFound(c)
}
