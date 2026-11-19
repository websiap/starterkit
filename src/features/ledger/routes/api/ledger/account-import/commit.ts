import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAccountImport } from '@/features/ledger/contract'

/** `{ records }` → `{ created }`, every row or none; refused with `{ error, issues }` when any row has a problem. */
export const POST: Handler<Env> = async (c) => {
  const records = parseAccountImport(await jsonInput(c))
  if ('error' in records) return c.json(records, 400)
  const result = await database(c.env).ledgerCommitAccountsImport(records)
  if ('error' in result) return c.json({ error: result.error, issues: result.issues }, result.status as ContentfulStatusCode)
  return c.json(result)
}
