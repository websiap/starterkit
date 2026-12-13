import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const csv = await database(c.env).sapabotExportLeadsCsv()
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="prospek-sapabot-${Date.now()}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
