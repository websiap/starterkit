import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseSetup } from '@/features/ledger/contract'

/** The setup wizard's answers (admin only, by path): creates the books once. */
export const POST: Handler<Env> = async (c) => {
  const input = parseSetup(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const result = await database(c.env).ledgerSetup(c.get('user').id, input)
  if ('error' in result) return c.json({ error: result.error, field: result.field }, result.status as ContentfulStatusCode)
  return c.json(result, 201)
}
