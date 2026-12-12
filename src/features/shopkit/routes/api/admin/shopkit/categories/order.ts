import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Saves the order of categories: `{ ids: [...] }`, first to last. */
export const POST: Handler<Env> = async (c) => {
  const ids = (await jsonInput(c))?.ids
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) return invalidRequest(c)
  return c.json(await database(c.env).shopkitOrderCategories(ids as number[]))
}
