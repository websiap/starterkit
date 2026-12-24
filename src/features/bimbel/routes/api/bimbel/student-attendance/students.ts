import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { branchQuery, reply, userId } from '@/features/bimbel/http'

/** Students to pick for a lesson outside the schedule (`?q=`), with their programs on `?tanggal=`. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelLessonStudents(userId(c), branch, c.req.query('tanggal') ?? null, c.req.query('q') ?? ''))
}
