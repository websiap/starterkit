import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { branchQuery, reply, userId } from '@/features/bimbel/http'

/** The month's profit and loss: `?bulan=YYYY-MM&cabang=`. The central admin also gets every branch. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelCashReport(userId(c), branch, c.req.query('bulan') ?? null))
}
