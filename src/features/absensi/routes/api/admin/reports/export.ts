import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { csvResponse } from '@/features/common/http'
import { database } from '@/server/db'

/** GET /api/admin/reports/export?…: the filtered report as a CSV download (same filters as the list). */
export const GET: Handler<Env> = async (c) => {
  const { csv, truncated, from, to } = await database(c.env).absensiExportReport(new URL(c.req.url).search)
  const name = ['absensi', from, to].filter(Boolean).join('_')
  return csvResponse(csv, name, { 'X-Export-Truncated': truncated ? 'true' : 'false' })
}
