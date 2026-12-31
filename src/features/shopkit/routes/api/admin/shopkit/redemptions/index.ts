import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { REDEMPTION_STATUSES, type RedemptionStatusParam } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

/** List redemption requests (masked only: never returns full bank number, owner name, or address). */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [on, use, open] = await Promise.all([db.shopkitPointsEnabled(), db.shopkitPointsUse(), db.shopkitHasOpenRedemption()])
  if (!(on && use !== 'balance') && !open) return notFound(c, 'Penukaran Hadiah')
  const rawStatus = c.req.query('status') ?? ''
  const status = (REDEMPTION_STATUSES as readonly string[]).includes(rawStatus) ? rawStatus as RedemptionStatusParam : undefined
  const rawPage = Number(c.req.query('page') ?? '1')
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const q = c.req.query('q') ?? ''
  return c.json(await db.shopkitListRedemptions({ status, q, page }))
}
