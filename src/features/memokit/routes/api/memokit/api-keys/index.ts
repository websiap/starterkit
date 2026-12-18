import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isFailure } from '@/features/memokit/contract'
import { jsonInput } from '@/features/auth/http'

export const GET: Handler<Env> = async c => c.json(await database(c.env).memokitListKeys(c.get('user').id))
export const POST: Handler<Env> = async c => {
  const result = await database(c.env).memokitCreateKey(c.get('user').id, await jsonInput(c))
  if (isFailure(result)) return c.json({ error: result.error }, result.status)
  return c.json(result, 201)
}
