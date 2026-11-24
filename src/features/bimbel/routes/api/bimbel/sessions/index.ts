import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, userId } from '@/features/bimbel/http'
import { parseId } from '@/features/bimbel/contract'

/** `?cabang=` and `?guru=` narrow the list. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  const teacher = c.req.query('guru')
  if (branch === false || (teacher && parseId(teacher) === null)) return c.json({ error: 'Filter tidak valid.' }, 400)
  return reply(c, await database(c.env).bimbelSessionList(userId(c), branch, teacher ? parseId(teacher) : null))
}

export const POST: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelSessionCreate(userId(c), branch, input), 201)
}
