import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, mailDeliverSoon, notFound } from '@/features/shopkit/http'
import { can } from '@/features/shopkit/permissions'
import { parseRedemptionAction, REDEMPTION_CODE } from '@/features/shopkit/points-contract'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Redemption detail: full bank number, owner name, and address ONLY with `point.redeem`. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  if (!REDEMPTION_CODE.test(code)) return notFound(c, 'Penukaran')
  const db = database(c.env)
  const full = can(await accessOf(c), 'point.redeem')
  const row = await db.shopkitGetRedemption(code, full)
  return row ? c.json(row) : notFound(c, 'Penukaran')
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
