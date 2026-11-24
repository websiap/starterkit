import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isError } from '@/features/bimbel/contract'
import { branchQuery, reply, userId } from '@/features/bimbel/http'

/** The month's entries as a CSV download. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  const result = await database(c.env).bimbelCashExport(userId(c), branch, c.req.query('bulan') ?? null)
  if (isError(result)) return reply(c, result)
  return new Response(result.csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${result.filename}"`, 'Cache-Control': 'no-store' } })
}
