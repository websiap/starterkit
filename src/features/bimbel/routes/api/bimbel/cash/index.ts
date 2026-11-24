import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, search, userId } from '@/features/bimbel/http'

/** `?bulan=YYYY-MM&cabang=&tipe=&q=`: the month's entries. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelCashList(userId(c), search(c)))

/** A manual entry in the branch of `?cabang=` (a branch admin's own when absent). */
export const POST: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelCashCreate(userId(c), branch, input), 201)
}
