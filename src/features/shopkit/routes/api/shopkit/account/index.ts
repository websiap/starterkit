import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { accountAnswer, customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'
import { parseAccount } from '@/features/shopkit/customer'

// Public: the signed-in customer's own account (`{ account: null }` when nobody is signed in).
export const access = 'public'

export const GET: Handler<Env> = async (c) => c.json({ account: await database(c.env).shopkitAccount(await customerHash(c)) })

/** Profile and saved addresses. */
export const PUT: Handler<Env> = async (c) => {
  const parsed = parseAccount(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  return accountAnswer(c, await database(c.env).shopkitSaveAccount(await customerHash(c), parsed.value))
}
