import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** O(1) total held + paged customers with balance > 0 + monthly in/out by kind. */
export const GET: Handler<Env> = async (c) => {
  const rawPage = Number(c.req.query('page') ?? '1')
  const rawSize = Number(c.req.query('size') ?? '20')
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const size = Number.isInteger(rawSize) && rawSize >= 1 && rawSize <= 50 ? rawSize : 20
  return c.json(await database(c.env).shopkitBalanceOverview({ page, size }))
}
