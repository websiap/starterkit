import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseItemImport } from '@/features/items/contract'

/** `{ records }` pasted items → `{ issues }` per row and field. Writes nothing. */
export const POST: Handler<Env> = async (c) => {
  const records = parseItemImport(await jsonInput(c))
  if ('error' in records) return c.json(records, 400)
  return c.json(await database(c.env).itemsPreviewImport(records))
}
