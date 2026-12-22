import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest, poAnswer } from '@/features/shopkit/http'
import { parsePoWant } from '@/features/shopkit/po'
import { database } from '@/server/db'

// Public: for the signed-in partner (the Durable Object checks the session and the group).
export const access = 'public'

/** How many more the partner needs once a product is full: `{ code, combo, wanted }`. Feedback only. */
export const POST: Handler<Env> = async (c) => {
  const input = parsePoWant(await jsonInput(c))
  if (!input) return invalidRequest(c)
  return poAnswer(c, await database(c.env).shopkitWantPo(await customerHash(c), c.req.param('code') ?? '', input))
}
