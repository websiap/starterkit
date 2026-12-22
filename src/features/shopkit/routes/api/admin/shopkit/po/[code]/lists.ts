import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, poAnswer } from '@/features/shopkit/http'
import { parsePoReduce } from '@/features/shopkit/po'
import { database } from '@/server/db'

/** The recap: quantities per product and each partner's list. */
export const GET: Handler<Env> = async (c) => poAnswer(c, await database(c.env).shopkitPoRecap(c.req.param('code') ?? ''))

/** Takes some off a partner's list: `{ entryId, from, qty, reason }`. Answers the recap. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parsePoReduce(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  return poAnswer(c, await database(c.env).shopkitReducePo(c.get('user').id, c.req.param('code') ?? '', parsed.value))
}
