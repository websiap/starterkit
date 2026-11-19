import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { accountParam } from '@/features/banking/http'
import { parseStatementRecords } from '@/features/banking/statement-paste'

/** `?account=<id>`, `{ records }` → `{ issues }` per row and field (duplicates on the row). Writes nothing. */
export const POST: Handler<Env> = async (c) => {
  const account = accountParam(c)
  if (account === null) return c.json({ error: 'Pilih akun kas atau bank.', field: 'account' }, 400)
  const records = parseStatementRecords(await jsonInput(c))
  if ('error' in records) return c.json(records, 400)
  return reply(c, await database(c.env).bankingPreviewStatement(account, records))
}
