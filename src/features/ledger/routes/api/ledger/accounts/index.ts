import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAccount } from '@/features/ledger/contract'
import { reply } from '@/features/ledger/http'

/** The whole chart of accounts with balances. */
export const GET: Handler<Env> = async (c) => c.json({ items: await database(c.env).ledgerAccounts() })

export const POST: Handler<Env> = async (c) => {
  const input = parseAccount(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).ledgerCreateAccount(input), 201)
}
