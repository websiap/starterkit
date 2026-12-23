import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, search, userId } from '@/features/bimbel/http'

export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelStudentList(userId(c), search(c)))

/**
 * Registers a student in the branch named by `?cabang=` (a branch admin's own branch when absent): the student's fields
 * plus `programId` (null: no program yet), `startOn`, `items`, `discount`, `payNow`, `method`.
 */
export const POST: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelStudentRegister(userId(c), branch, input), 201)
}
