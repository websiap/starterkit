import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { accountParam } from '@/features/banking/http'

/** `?account=<id>` → `{ categorized, skipped, reasons }`: every active rule, in order, on the lines of the account still new. */
export const POST: Handler<Env> = async (c) => {
  const account = accountParam(c)
  if (account === null) return c.json({ error: 'Pilih akun kas atau bank.', field: 'account' }, 400)
  return reply(c, await database(c.env).bankingApplyRules(c.get('user').id, account))
}
