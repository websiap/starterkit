import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { accountAnswer, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: Masuk with email and password; limited per email and per visitor.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  return accountAnswer(c, await database(c.env).shopkitLogin(body.email, body.password, clientKey(c)))
}
