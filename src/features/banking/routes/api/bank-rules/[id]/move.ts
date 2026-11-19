import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseMove } from '@/features/banking/contract'

/** `{ direction: 'up' | 'down' }` → `{ rules }`: one place earlier or later in the order the rules run. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const direction = parseMove(await jsonInput(c))
  if (typeof direction !== 'string') return c.json(direction, 400)
  return reply(c, await database(c.env).bankingMoveRule(id, direction))
}
