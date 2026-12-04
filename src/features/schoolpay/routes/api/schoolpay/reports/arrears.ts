import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { monthValue, parseId } from '@/features/schoolpay/contract'
import { reply, userId, yearQuery } from '@/features/schoolpay/http'

/** Tunggakan: `?tahun=` (active year), `?bulan=` 1–12 (this month), `?kelas=` (id, or `none` for students without a class). */
export const GET: Handler<Env> = async (c) => {
  const year = yearQuery(c)
  if (year === false) return c.json({ error: 'Tahun ajaran tidak valid.' }, 400)
  const kelas = c.req.query('kelas')
  const classId = kelas === 'none' ? 0 : kelas ? parseId(kelas) : null
  return reply(c, await database(c.env).schoolpayArrears(userId(c), year, monthValue(c.req.query('bulan') ?? null), classId))
}
