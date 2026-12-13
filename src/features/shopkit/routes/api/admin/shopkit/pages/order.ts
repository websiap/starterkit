import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { PAGE_LIMITS } from '@/features/shopkit/page'
import { database } from '@/server/db'

/** Saves the order of pages: `{ ids: [...] }`, first to last. */
export const POST: Handler<Env> = async (c) => {
  const ids = (await jsonInput(c))?.ids
  if (!Array.isArray(ids) || ids.length > PAGE_LIMITS.pages || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) return invalidRequest(c)
  return c.json(await database(c.env).shopkitOrderPages(ids as number[]))
}
