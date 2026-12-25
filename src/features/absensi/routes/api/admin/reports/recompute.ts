import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { MONTH_PATTERN } from '@/features/attendance/contract'
import { database } from '@/server/db'

const invalid = { error: 'Bulan tidak valid.' }

/** `?month=YYYY-MM` (default: the period running today): the rows whose minutes no longer fit the holidays and work days. Changes nothing. */
export const GET: Handler<Env> = async (c) => {
  const month = c.req.query('month')
  if (month !== undefined && !MONTH_PATTERN.test(month)) return c.json(invalid, 400)
  return c.json(await database(c.env).absensiPreviewRecompute(month))
}

/** Stores them, for the period of `{ month }`. */
export const POST: Handler<Env> = async (c) => {
  const month = (await jsonInput(c))?.month
  if (typeof month !== 'string' || !MONTH_PATTERN.test(month)) return c.json(invalid, 400)
  return c.json(await database(c.env).absensiApplyRecompute(c.get('user').id, month))
}
