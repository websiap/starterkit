import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseSequence } from '@/features/ledger/sequences'

/** `{ prefix, nextNumber, padding }`: changes the sequence of one document type (admin only, by path). */
export const PUT: Handler<Env> = async (c) => {
  const input = parseSequence(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).ledgerUpdateSequence(c.req.param('docType') ?? '', input))
}
