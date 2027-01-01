import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseAffiliatePage, parsePayoutBatch } from '@/features/shopkit/affiliate-contract'
import { invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { dayIn } from '@/features/shopkit/report'
import { database } from '@/server/db'

/** Pelanggan > Afiliasi > Pencairan (`affiliate.payout`): history list and batch payout creation. */
export const GET: Handler<Env> = async (c) => {
  const url = new URL(c.req.url)
  const page = parseAffiliatePage(url.searchParams.get('page'))
  const status = url.searchParams.get('status') ?? 'all'
  const affiliateCode = url.searchParams.get('affiliate') ?? ''
  return c.json(await database(c.env).shopkitListPayouts({ status, affiliateCode, page }))
}

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const db = database(c.env)
  const general = await db.shopkitGeneral()
  const today = dayIn(Date.now(), general.timezone || 'Asia/Jakarta')
  const parsed = parsePayoutBatch(body, today)
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitCreatePayoutBatch(c.get('user').id, parsed.value, new URL(c.req.url).origin)
  if (result.results.some((r) => r.ok)) mailDeliverSoon(c)
  return c.json(result)
}
