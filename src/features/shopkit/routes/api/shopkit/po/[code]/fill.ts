import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest, poAnswer } from '@/features/shopkit/http'
import { parsePoFill } from '@/features/shopkit/po'
import { database } from '@/server/db'

// Public: for the signed-in partner (the Durable Object checks the session and the group).
export const access = 'public'

/** Adds to the partner's list: `{ lines: [{ code, combo, from, qty }] }`. Answers the list as saved. */
export const POST: Handler<Env> = async (c) => {
  const input = parsePoFill(await jsonInput(c))
  if (!input) return invalidRequest(c)
  return poAnswer(c, await database(c.env).shopkitFillPo(await customerHash(c), c.req.param('code') ?? '', input))
}
