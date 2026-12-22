import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, poAnswer } from '@/features/shopkit/http'
import { parsePo } from '@/features/shopkit/po'
import { database } from '@/server/db'

/** PO List periods: search, sort, paging. */
export const GET: Handler<Env> = async (c) => poAnswer(c, await database(c.env).shopkitListPo(new URL(c.req.url).search))

/** Adds a draft period. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parsePo(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  return poAnswer(c, await database(c.env).shopkitSavePo(parsed.value, null), 201)
}
