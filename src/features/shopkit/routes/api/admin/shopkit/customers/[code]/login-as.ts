import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { STAFF_SESSION_HOURS } from '@/features/shopkit/customer-auth'
import { CUSTOMER_CODE } from '@/features/shopkit/customer'
import { customerCookie, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Login Sebagai Pelanggan: sets this browser's storefront session to the customer for two hours. */
export const POST: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  const result = CUSTOMER_CODE.test(code) ? await database(c.env).shopkitLoginAs(c.get('user').id, code) : null
  if (!result) return notFound(c, 'Pelanggan')
  customerCookie(c, result.token, STAFF_SESSION_HOURS * 3600)
  return c.json({ ok: true, url: '/akun' })
}
