import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseJournal } from '@/features/ledger/contract'
import { reply } from '@/features/ledger/http'

/** Manual journals: `?q=&status=&sort=&page=&size=&from=&to=`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).ledgerJournals(new URL(c.req.url).search))

export const POST: Handler<Env> = async (c) => {
  const input = parseJournal(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).ledgerSaveJournal(c.get('user').id, input), 201)
}
