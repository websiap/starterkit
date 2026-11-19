import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseContactImport } from '@/features/contacts/contract'

/** `{ kind, records }` pasted contacts → `{ issues }` per row and field. Writes nothing. */
export const POST: Handler<Env> = async (c) => {
  const input = parseContactImport(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return c.json(await database(c.env).contactsPreviewImport(input.kind, input.records))
}
