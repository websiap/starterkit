import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseEntriesQuery } from '@/features/ledger/contract'
import { idParam, invalidId, reply } from '@/features/ledger/http'

/** `?from=&to=&page=&size=`: the account's entries in the period, with the balance before and after it. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const query = parseEntriesQuery(new URL(c.req.url).searchParams)
  if ('error' in query) return c.json(query, 400)
  return reply(c, await database(c.env).ledgerAccountEntries(id, query))
}
