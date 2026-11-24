import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, userId } from '@/features/bimbel/http'

/** `{ year, month }` for the branch of `?cabang=` (central admin: none means all branches). Idempotent. */
export const POST: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelBillGenerate(userId(c), branch, input))
}
