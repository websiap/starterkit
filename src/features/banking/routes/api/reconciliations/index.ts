import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { accountParam } from '@/features/banking/http'
import { parseReconcile } from '@/features/banking/contract'

/** `?account=<id>`: the account's reconciliations, newest first. */
export const GET: Handler<Env> = async (c) => {
  const account = accountParam(c)
  if (account === null) return c.json({ error: 'Pilih akun kas atau bank.', field: 'account' }, 400)
  return c.json(await database(c.env).bankingReconciliations(account))
}

/** `{ accountId, statementDate, statementBalance, items: [{ sourceType, sourceId }] }`: finishes a reconciliation; refused while the difference is not zero. */
export const POST: Handler<Env> = async (c) => {
  const input = parseReconcile(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).bankingFinishReconciliation(c.get('user').id, input), 201)
}
