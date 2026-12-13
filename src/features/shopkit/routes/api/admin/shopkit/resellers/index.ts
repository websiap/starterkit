import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseResellerGroup } from '@/features/shopkit/customer'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Grup Reseller, with member counts. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitResellerGroups())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseResellerGroup(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = (await database(c.env).shopkitSaveResellerGroup(parsed.value, null))!
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
