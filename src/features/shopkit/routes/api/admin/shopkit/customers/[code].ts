import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { CUSTOMER_CODE, parseCustomer } from '@/features/shopkit/customer'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

const codeOf = (code: string | undefined) => code && CUSTOMER_CODE.test(code) ? code : null

export const GET: Handler<Env> = async (c) => {
  const code = codeOf(c.req.param('code'))
  const customer = code ? await database(c.env).shopkitGetCustomer(code) : null
  return customer ? c.json(customer) : notFound(c, 'Pelanggan')
}

export const PUT: Handler<Env> = async (c) => {
  const code = codeOf(c.req.param('code'))
  if (!code) return notFound(c, 'Pelanggan')
  const parsed = parseCustomer(await jsonInput(c), { allowLooseEmail: true })
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitSaveCustomer(parsed.value, code)
  if (!result) return notFound(c, 'Pelanggan')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

/** Deletes the customer; its orders stay. */
export const DELETE: Handler<Env> = async (c) => {
  const code = codeOf(c.req.param('code'))
  const result = code ? await database(c.env).shopkitDeleteCustomer(code) : null
  if (!result) return notFound(c, 'Pelanggan')
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}
