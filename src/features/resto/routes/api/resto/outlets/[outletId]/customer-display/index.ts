import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Reads customer display config for an outlet. Cashiers and above. */
export const GET: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoCustomerDisplay(c.get('user').id, p.outletId)) : badId(c)
}

/** Updates customer display config for an outlet. Supervisors and company admins. */
export const PUT: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoUpdateCustomerDisplay(c.get('user').id, p.outletId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
