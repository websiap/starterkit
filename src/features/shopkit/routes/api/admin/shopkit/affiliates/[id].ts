import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseAffiliateAction } from '@/features/shopkit/affiliate-contract'
import { invalidRequest, mailDeliverSoon, notFound } from '@/features/shopkit/http'
import { can } from '@/features/shopkit/permissions'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

const idOf = (raw: string | undefined) => raw && /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : null

/** Affiliate detail: full bank fields leave the server ONLY for `affiliate.payout`. */
export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return notFound(c, 'Afiliasi')
  const fullBank = can(await accessOf(c), 'affiliate.payout')
  const item = await database(c.env).shopkitGetAffiliate(id, fullBank)
  if (!item) return notFound(c, 'Afiliasi')
  return c.json(item)
}

/** Staff actions: approve, reject (reason), stop (reason), restart, or change code. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return notFound(c, 'Afiliasi')
  const parsed = parseAffiliateAction(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitActAffiliate(c.get('user').id, id, parsed.value, new URL(c.req.url).origin)
  if (!result) return notFound(c, 'Afiliasi')
  if ('ok' in result) {
    if (parsed.value.action === 'approve' || parsed.value.action === 'reject') mailDeliverSoon(c)
    return c.json(result)
  }
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
