import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** GET /api/admin/reports/export?…: the filtered report as a CSV download (same filters as the list). */
export const GET: Handler<Env> = async (c) => {
  const { csv, truncated, from, to } = await database(c.env).absensiExportReport(new URL(c.req.url).search)
  const name = ['absensi', from, to].filter(Boolean).join('_')
  return new Response('﻿' + csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${name}.csv"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Export-Truncated': truncated ? 'true' : 'false',
  } })
}
