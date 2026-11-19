import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { accountParam } from '@/features/banking/http'

/** `?account=<id>`: the status tabs' counts and the latest statement balance. */
export const GET: Handler<Env> = async (c) => {
  const account = accountParam(c)
  if (account === null) return c.json({ error: 'Pilih akun kas atau bank.', field: 'account' }, 400)
  return c.json(await database(c.env).bankingStatementSummary(account))
}
