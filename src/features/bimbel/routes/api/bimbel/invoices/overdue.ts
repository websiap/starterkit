import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { branchQuery, reply, userId } from '@/features/bimbel/http'

/** `Tunggakan`: open invoices past their due date, grouped by student. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelArrears(userId(c), branch))
}
