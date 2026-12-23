import { jsonInput } from '@/features/auth/http'
import { api, badRequest, shown } from '@/features/alurkerja/api'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { dataSetSummary } from '@/features/alurkerja/views'

const LIMIT = 500

/** `?q=&limit=` (at most 500). `truncated`: more rows match than were returned. */
export const GET = api('read', async (c, db, { userId }) => {
  const id = parsePositiveId(c.req.param('id'))
  const limit = parsePositiveId(c.req.query('limit') ?? String(LIMIT))
  if (!id || !limit || limit > LIMIT) return badRequest('Parameter Data Set tidak valid.')
  return shown(await db.alurkerjaGetDataSet(userId, id, { search: c.req.query('q'), limit: limit + 1 }), (data) => ({
    ...dataSetSummary(data),
    rows: data.rows.slice(0, limit).map((row) => ({ id: row.id, data: row.data })),
    truncated: data.rows.length > limit,
  }))
})

/** Adds one row: an object keyed by column key. */
export const POST = api('write', async (c, db, { userId }) => {
  const id = parsePositiveId(c.req.param('id'))
  const body = await jsonInput(c)
  if (!id || !body) return badRequest('Data baris tidak valid.')
  return shown(await db.alurkerjaSaveDataSetRow(userId, id, body), (row) => ({ id: row.id, data: row.data }), 201)
})
