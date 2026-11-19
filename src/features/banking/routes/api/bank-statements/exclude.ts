import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseLineSelection } from '@/features/banking/contract'

/** `{ lineIds }` → `{ excluded }`: new lines set aside, posting nothing. */
export const POST: Handler<Env> = async (c) => {
  const input = parseLineSelection(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).bankingExcludeLines(input.lineIds))
}
