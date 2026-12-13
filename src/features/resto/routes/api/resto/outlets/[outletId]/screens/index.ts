import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Lists screens paired to this outlet. Supervisors and company admins. */
export const GET: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoListScreens(c.get('user').id, p.outletId)) : badId(c)
}

/** Approves a 6-digit pairing code for this outlet. Supervisors and company admins. */
export const POST: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoApproveScreen(c.get('user').id, p.outletId, input), 201) : c.json({ error: 'Input tidak valid.' }, 400)
}
