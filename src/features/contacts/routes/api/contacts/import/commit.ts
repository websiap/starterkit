import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseContactImport } from '@/features/contacts/contract'

/** `{ kind, records }` → `{ created }`, every row or none; refused with `{ error, issues }` when any row has a problem. */
export const POST: Handler<Env> = async (c) => {
  const input = parseContactImport(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const result = await database(c.env).contactsCommitImport(c.get('user').id, input.kind, input.records)
  if ('error' in result) return c.json({ error: result.error, ...('issues' in result ? { issues: result.issues } : {}), ...('field' in result && result.field ? { field: result.field } : {}) }, result.status as ContentfulStatusCode)
  return c.json(result)
}
