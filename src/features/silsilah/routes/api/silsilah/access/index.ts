import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

/** The caller's own access, and (admin) every account's. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const actor = actorOf(c)
  const me = await db.silsilahMyAccess(actor)
  if (!actor.admin) return c.json({ me })
  const accounts = await db.silsilahListAccess(actor)
  return respond(c, Array.isArray(accounts) ? { me, accounts } : accounts)
}
