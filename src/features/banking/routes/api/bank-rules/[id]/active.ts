import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseActive } from '@/features/banking/contract'

/** `{ active }` → `{ rule }`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const active = parseActive(await jsonInput(c))
  if (typeof active !== 'boolean') return c.json(active, 400)
  return reply(c, await database(c.env).bankingSetRuleActive(id, active))
}
