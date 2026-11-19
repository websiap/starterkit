import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { accountParam } from '@/features/banking/http'
import { parseStatementRecords } from '@/features/banking/statement-paste'

/** `?account=<id>`, `{ records }` → `{ added, batchId }`, every row or none; refused with `{ error, issues }` when any row has a problem. */
export const POST: Handler<Env> = async (c) => {
  const account = accountParam(c)
  if (account === null) return c.json({ error: 'Pilih akun kas atau bank.', field: 'account' }, 400)
  const records = parseStatementRecords(await jsonInput(c))
  if ('error' in records) return c.json(records, 400)
  const result = await database(c.env).bankingCommitStatement(c.get('user').id, account, records)
  if ('error' in result) return c.json({ error: result.error, issues: result.issues }, result.status as ContentfulStatusCode)
  return c.json(result, 201)
}
