import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { MONTH_PATTERN } from '@/features/attendance/contract'
import { csvResponse } from '@/features/common/http'
import { recapCsv } from '@/features/reports/recap'
import { database } from '@/server/db'

/** GET /api/admin/recap/export?month=YYYY-MM: the month's recap as a CSV download. */
export const GET: Handler<Env> = async (c) => {
  const month = c.req.query('month')
  if (month !== undefined && !MONTH_PATTERN.test(month)) return c.json({ error: 'Bulan tidak valid.' }, 400)
  const recap = await database(c.env).absensiMonthRecap(month)
  return csvResponse(recapCsv(recap), `rekap-absensi_${recap.month}`)
}
