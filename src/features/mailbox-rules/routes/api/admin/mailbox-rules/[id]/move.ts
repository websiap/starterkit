import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { isId } from '@/features/mailbox-rules/contract'
import { missingRule } from './index'

/** `{ direction: 'up' | 'down' }`: swaps the rule with its neighbour. At the top or bottom nothing changes. */
export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const body = await jsonInput(c)
  const direction = body?.direction
  if (direction !== 'up' && direction !== 'down') return c.json({ error: 'Arah harus up atau down.' }, 400)
  if (!isId(id) || !(await database(c.env).mailboxRulesMove(id, direction))) return missingRule(c)
  return c.json({ ok: true })
}
