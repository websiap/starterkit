import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { MONTH_PATTERN } from '@/features/attendance/contract'
import { database } from '@/server/db'

/** `?month=YYYY-MM` (default: the period running today): one line per employee. */
export const GET: Handler<Env> = async (c) => {
  const month = c.req.query('month')
  if (month !== undefined && !MONTH_PATTERN.test(month)) return c.json({ error: 'Bulan tidak valid.' }, 400)
  return c.json(await database(c.env).absensiMonthRecap(month))
}
