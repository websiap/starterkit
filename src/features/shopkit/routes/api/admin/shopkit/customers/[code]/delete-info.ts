import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { CUSTOMER_CODE } from '@/features/shopkit/customer'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Pre-delete check: whether deletion is blocked (PO list / waiting or approved redemption) and usable points that would be lost. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code')
  if (!code || !CUSTOMER_CODE.test(code)) return notFound(c, 'Pelanggan')
  const info = await database(c.env).shopkitCustomerDeleteInfo(code)
  return info ? c.json(info) : notFound(c, 'Pelanggan')
}
