import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseSalesAccounts } from '@/features/sales/contract'

/** The discount and write-off accounts and their fallbacks (admin only, by path). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).salesAccounts())

/** `{ discountAccountId, writeOffAccountId }` (null clears one): chooses the accounts. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseSalesAccounts(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).salesSaveAccounts(input))
}
