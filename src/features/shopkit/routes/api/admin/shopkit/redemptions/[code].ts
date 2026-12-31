import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, mailDeliverSoon, notFound } from '@/features/shopkit/http'
import { can } from '@/features/shopkit/permissions'
import { parseRedemptionAction, REDEMPTION_CODE } from '@/features/shopkit/points-contract'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Redemption detail: full bank number, owner name, and address ONLY with `point.redeem`. Finished requests are 404 while points are off. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  if (!REDEMPTION_CODE.test(code)) return notFound(c, 'Penukaran')
  const db = database(c.env)
  const [on, access] = await Promise.all([db.shopkitPointsEnabled(), accessOf(c)])
  const row = await db.shopkitGetRedemption(code, can(access, 'point.redeem'))
  if (!row) return notFound(c, 'Penukaran')
  if (!on && row.status !== 'waiting' && row.status !== 'approved') return notFound(c, 'Penukaran')
  return c.json(row)
}

/** Approve, finish, or reject a redemption (`seenStatus` required). Works while points are off so staff can answer waiting requests. */
export const POST: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  const parsed = parseRedemptionAction(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  if (!REDEMPTION_CODE.test(code)) return notFound(c, 'Penukaran')
  const result = await database(c.env).shopkitActRedemption(c.get('user').id, code, parsed.value, new URL(c.req.url).origin)
  if (!result) return notFound(c, 'Penukaran')
  if ('ok' in result) { mailDeliverSoon(c); return c.json(result) }
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
