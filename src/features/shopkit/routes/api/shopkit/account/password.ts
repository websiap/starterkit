import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { accountAnswer, customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public (checked by the customer session): Ubah Password with the current one.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  return accountAnswer(c, await database(c.env).shopkitChangeCustomerPassword(await customerHash(c), body.current, body.password))
}
