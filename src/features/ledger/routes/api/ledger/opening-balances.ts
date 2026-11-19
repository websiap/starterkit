import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { NOT_SET_UP, parseOpening } from '@/features/ledger/contract'
import { reply } from '@/features/ledger/http'

/** The amounts on the opening balance screen, its date (the books start), and the version to save with. */
export const GET: Handler<Env> = async (c) => {
  const opening = await database(c.env).ledgerOpeningBalances()
  return opening ? c.json(opening) : c.json({ error: NOT_SET_UP.error }, 409)
}

/** `{ version, lines: [{ accountId, debit, credit }] }`: replaces the opening journal and re-posts it. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseOpening(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).ledgerSaveOpeningBalances(c.get('user').id, input))
}
