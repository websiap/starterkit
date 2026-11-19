import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'

/** `?q=` → `{ candidates, contact }`: what the line can be matched to (same amount on its account), suggestions first. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).bankingMatchCandidates(id, (c.req.query('q') ?? '').slice(0, 100)))
}
