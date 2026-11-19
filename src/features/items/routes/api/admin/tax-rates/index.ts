import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseTaxRate } from '@/features/items/contract'

/** A new tax rate (admin only, by path). Reading the rates is `GET /api/tax-rates`, open to every signed-in account. */
export const POST: Handler<Env> = async (c) => {
  const input = parseTaxRate(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).itemsCreateTaxRate(input), 201)
}
