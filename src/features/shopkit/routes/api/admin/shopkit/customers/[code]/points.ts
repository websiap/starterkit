import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { CUSTOMER_CODE } from '@/features/shopkit/customer'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { parseAdjustPointsPayload } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

const codeOf = (code: string | undefined) => code && CUSTOMER_CODE.test(code) ? code : null

/** Customer's points per period, Tertunda, and paginated history (20/page). Hidden (404) while points are off. */
export const GET: Handler<Env> = async (c) => {
  const code = codeOf(c.req.param('code'))
  if (!code) return notFound(c, 'Pelanggan')
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const rawPage = Number(c.req.query('page') ?? '1')
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const data = await db.shopkitCustomerPoints(code, page)
  return data ? c.json(data) : notFound(c, 'Pelanggan')
}

/** Staff Ubah Poin (rate-limited 10 per customer per 15 min). Hidden (404) while points are off. */
export const POST: Handler<Env> = async (c) => {
  const code = codeOf(c.req.param('code'))
  if (!code) return notFound(c, 'Pelanggan')
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) return notFound(c, 'Poin Loyalitas')
  const parsed = parseAdjustPointsPayload(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await db.shopkitAdjustPoints(c.get('user').id, { customerCode: code, ...parsed.value })
  if (!result) return notFound(c, 'Pelanggan')
  if ('ok' in result) return c.json(result)
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
