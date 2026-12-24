import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, userId } from '@/features/bimbel/http'

/** One day's lessons: `?tanggal=` (today when absent), `?cabang=` for an admin. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelLessonDay(userId(c), branch, c.req.query('tanggal') ?? null))
}

/** One tap: `{ enrollmentId, date, startMin, status, note?, teacherId?, fresh? }`. Sent twice, it saves one record. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  return input instanceof Response ? input : reply(c, await database(c.env).bimbelLessonSave(userId(c), input))
}
