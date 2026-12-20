import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { buildCsv } from '@/features/alurkerja/csv'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID Data Set tidak valid.' }, 400)
  const search = c.req.query('q') || undefined
  const result = await database(c.env).alurkerjaGetDataSet(user.id, id, { search, limit: 2000 })
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)

  const ds = result.data
  const headers = ds.columns.map((col) => col.label)
  const rows = ds.rows.map((r) => ds.columns.map((col) => r.data[col.key] ?? ''))
  const csv = buildCsv(headers, rows)
  const safeName = ds.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `dataset-${ds.id}`

  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${safeName}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
