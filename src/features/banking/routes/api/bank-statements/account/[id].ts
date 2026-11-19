import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId } from '@/features/ledger/http'

/** One account's pasted statement lines: `/api/bank-statements/account/<id>?q=&status=&from=&to=&sort=&page=&size=` (the id in the path, so a list can add its own query). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return c.json(await database(c.env).bankingStatementLines(id, new URL(c.req.url).search))
}
