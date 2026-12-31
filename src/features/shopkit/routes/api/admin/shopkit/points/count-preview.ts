import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isValidIsoDay } from '@/features/shopkit/points-contract'
import { database } from '@/server/db'

/** Preview paid orders and estimated rows written for "Hitung belanja sejak 1 Januari". */
export const GET: Handler<Env> = async (c) => {
  const from = c.req.query('from') ?? ''
  return c.json(await database(c.env).shopkitCountPreview(isValidIsoDay(from) ? from : undefined))
}
