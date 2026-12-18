import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isFailure } from '@/features/memokit/contract'
import { jsonInput } from '@/features/auth/http'

export const POST: Handler<Env> = async c => {
  const result = await database(c.env).memokitImportData(c.get('user').id, await jsonInput(c))
  if (isFailure(result)) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
