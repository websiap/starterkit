import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { parseOrderEdit } from '@/features/shopkit/order'
import { accessOf, orderFor } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Detail Order. */
export const GET: Handler<Env> = async (c) => {
  const number = c.req.param('number') ?? ''
  const order = number.length <= 40 ? await database(c.env).shopkitGetOrder(number) : null
  return order ? c.json(orderFor(await accessOf(c), order)) : notFound(c, 'Pesanan')
}

/** Edit Order: the whole form (order.ts `OrderEdit`), while the order is unpaid and not sent. */
export const PUT: Handler<Env> = async (c) => {
  const parsed = parseOrderEdit(await jsonInput(c), { allowLooseEmail: true })
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitEditOrder(c.get('user').id, c.req.param('number') ?? '', parsed.value)
  if (!result) return notFound(c, 'Pesanan')
  return 'ok' in result ? c.json(result) : 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
