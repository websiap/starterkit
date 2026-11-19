import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseCategorize } from '@/features/banking/contract'

/** `{ lineIds, counterAccountId, contactId?, memo? }` → `{ categorized }`: each new line becomes a money-in or money-out transaction; every line or none. */
export const POST: Handler<Env> = async (c) => {
  const input = parseCategorize(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).bankingCategorizeLines(c.get('user').id, input))
}
