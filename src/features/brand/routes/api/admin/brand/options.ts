import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

/** `{ logoDisplay, shortName, maskableColor }`, all three. 422 with `errors` by field when one is invalid. */
export const PUT: Handler<Env> = async (c) => {
  const result = await database(c.env).brandSaveOptions(c.get('user').id, await jsonInput(c))
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}
