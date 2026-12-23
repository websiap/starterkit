import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { branchQuery, reply, userId } from '@/features/bimbel/http'

/** Billed and paid per program and category for the invoices due in `?bulan=`. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelProgramReport(userId(c), branch, c.req.query('bulan') ?? null))
}
