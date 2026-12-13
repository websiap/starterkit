import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Renames, updates stations, or revokes a screen of this outlet. Supervisors and company admins. */
export const PATCH: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId', 'screenId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoUpdateScreen(c.get('user').id, p.outletId, p.screenId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}

/** Removes a revoked screen from this outlet's list. Supervisors and company admins. */
export const DELETE: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId', 'screenId')
  return p ? reply(c, await database(c.env).restoDeleteScreen(c.get('user').id, p.outletId, p.screenId)) : badId(c)
}
