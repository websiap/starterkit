import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseCatalog } from '@/features/shopkit/catalog'
import { database } from '@/server/db'

/** The products an unsaved catalog form would hold. Reads only. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseCatalog(await jsonInput(c))
  return 'errors' in parsed ? c.json(parsed, 422) : c.json(await database(c.env).shopkitPreviewCatalog(parsed.value))
}
