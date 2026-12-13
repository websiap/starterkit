import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { CUSTOMER_CODE } from '@/features/shopkit/customer'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Ubah Password by staff. */
export const PUT: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = CUSTOMER_CODE.test(code) ? await database(c.env).shopkitSetCustomerPassword(c.get('user').id, code, body.password) : null
  if (!result) return notFound(c, 'Pelanggan')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}
