import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** What the signed-in staff account may do and whether Paket B points/redemptions are open; the admin hides the rest. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [access, on, open] = await Promise.all([accessOf(c), db.shopkitPointsEnabled(), db.shopkitHasOpenRedemption()])
  return c.json({ ...access, pointsOn: on, pointsOpen: on || open })
}
