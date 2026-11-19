import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { accountParam } from '@/features/banking/http'

/** `?account=<id>&date=YYYY-MM-DD`: the previous reconciliation and the sources a reconciliation to that date can clear. */
export const GET: Handler<Env> = async (c) => {
  const account = accountParam(c)
  if (account === null) return c.json({ error: 'Pilih akun kas atau bank.', field: 'account' }, 400)
  return reply(c, await database(c.env).bankingReconcilePlan(account, c.req.query('date') ?? ''))
}
