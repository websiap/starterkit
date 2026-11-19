import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseBankRule } from '@/features/banking/contract'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseBankRule(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).bankingSaveRule(input, id))
}

/** Lines the rule categorized stay categorized; they just stop naming it. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).bankingDeleteRule(id))
}
