import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Apps > Pelacakan. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitTracking())

/** Saves every field at once. 422 with `errors` by field when one is invalid; nothing is saved then. */
export const PUT: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitSaveTracking(c.get('user').id, await jsonInput(c))
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}
