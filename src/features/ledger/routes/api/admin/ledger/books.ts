import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseBooksUpdate } from '@/features/ledger/contract'
import { reply } from '@/features/ledger/http'

/** `{ baseCurrency, booksStartDate, fiscalStartMonth, timezone }` (admin only, by path). The first two only while nothing is recorded. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseBooksUpdate(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).ledgerUpdateBooks(input))
}
