import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseAdjustBalancePayload } from '@/features/shopkit/balance-contract'
import { CUSTOMER_CODE } from '@/features/shopkit/customer'
import { invalidRequest, mailDeliverSoon, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

const codeOf = (code: string | undefined) => code && CUSTOMER_CODE.test(code) ? code : null

/** Customer's balance and paginated history (20/page). Hidden (404) only when off and customer has no balance/history. */
export const GET: Handler<Env> = async (c) => {
  const code = codeOf(c.req.param('code'))
  if (!code) return notFound(c, 'Pelanggan')
  const rawPage = Number(c.req.query('page') ?? '1')
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const data = await database(c.env).shopkitCustomerBalance(code, page)
  if (!data) return notFound(c, 'Pelanggan')
  if (!data.enabled && data.amount === 0 && data.history.total === 0) return notFound(c, 'Saldo Pelanggan')
  return c.json(data)
}

/** Staff Ubah Saldo (rate-limited 10 per customer per 15 min). Refused while Saldo Pelanggan is off. */
export const POST: Handler<Env> = async (c) => {
  const code = codeOf(c.req.param('code'))
  if (!code) return notFound(c, 'Pelanggan')
  const parsed = parseAdjustBalancePayload(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitAdjustBalance(c.get('user').id, code, parsed.value, new URL(c.req.url).origin)
  if (!result) return notFound(c, 'Pelanggan')
  if ('ok' in result) {
    if (result.mailQueued) mailDeliverSoon(c)
    return c.json(result)
  }
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
