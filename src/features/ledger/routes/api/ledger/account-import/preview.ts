import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAccountImport } from '@/features/ledger/contract'

/** `{ records }` pasted accounts → `{ issues }` per row and field. Writes nothing. */
export const POST: Handler<Env> = async (c) => {
  const records = parseAccountImport(await jsonInput(c))
  if ('error' in records) return c.json(records, 400)
  return c.json(await database(c.env).ledgerPreviewAccountsImport(records))
}
