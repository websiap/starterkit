import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isFailure, parseRead } from '@/features/armada/contract'
import { respond } from '@/features/armada/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json({ items: await database(c.env).armadaNotifications(c.get('user').id) })

/** Marks the caller's own as read: `{ id }` for one, `{ until }` for everything up to that one. */
export const POST: Handler<Env> = async (c) => {
  const which = parseRead(await jsonInput(c))
  return respond(c, isFailure(which) ? which : await database(c.env).armadaReadNotifications(c.get('user').id, which))
}
