import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, branchQuery, reply, userId } from '@/features/bimbel/http'

/** Enrollments whose price differs from the price list in `?bulan=`. */
export const GET: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  return branch === false ? c.json({ error: 'Cabang tidak valid.' }, 400) : reply(c, await database(c.env).bimbelPriceOffers(userId(c), branch, c.req.query('bulan') ?? null))
}

/** `{ month, feeIds }`: `Terapkan harga baru` for the picked ones. */
export const POST: Handler<Env> = async (c) => {
  const branch = branchQuery(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelPriceOffersApply(userId(c), branch, input))
}
