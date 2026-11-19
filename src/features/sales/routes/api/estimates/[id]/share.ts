import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'

/** The live public link of the estimate, made first when there is none. Answers `{ token }`; the link is `/q/<token>`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).salesShare('estimate', id, 'get'))
}

/** Replaces the link with a new one: the old link stops working. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).salesShare('estimate', id, 'renew'))
}

/** Stops sharing: the link stops working until a new one is made. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).salesShare('estimate', id, 'stop'))
}
