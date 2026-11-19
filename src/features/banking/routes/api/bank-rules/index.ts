import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseBankRule } from '@/features/banking/contract'

/** Every bank rule, in the order they run. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).bankingRules())

/** A new rule, last in order. */
export const POST: Handler<Env> = async (c) => {
  const input = parseBankRule(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).bankingSaveRule(input), 201)
}
