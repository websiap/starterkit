import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { accountAnswer, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: sets a new password from a Lupa Password link and signs the customer in.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  return accountAnswer(c, await database(c.env).shopkitResetPassword(body.token, body.password))
}
