import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { body, reply, userId } from '@/features/schoolpay/http'

/** `{ password, confirm: 'RESET' }` (SPEC 13.3). Proof files leave the private bucket after the database write. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  const result = await database(c.env).schoolpayReset(userId(c), sessionToken(c), input)
  if ('error' in result) return reply(c, result)
  for (let i = 0; i < result.proofKeys.length; i += 1000) await c.env.PRIVATE_FILES.delete(result.proofKeys.slice(i, i + 1000))
  return reply(c, { success: true })
}
