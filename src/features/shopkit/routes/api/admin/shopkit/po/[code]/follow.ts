import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, poAnswer } from '@/features/shopkit/http'
import { parsePoFollow } from '@/features/shopkit/po'
import { refuse } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** One partner after payment opened: extend the deadline, note a warning, move or remove from the group (po.ts `PoFollow`). Answers the recap. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parsePoFollow(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  if (parsed.value.action === 'move' || parsed.value.action === 'remove') {
    const refused = await refuse(c, 'customer.edit')
    if (refused) return refused
  }
  return poAnswer(c, await database(c.env).shopkitFollowPo(c.get('user').id, c.req.param('code') ?? '', parsed.value))
}
