import { database } from '@/server/db'
import { v1 } from '@/features/sheetapi/auth'
import { rowsToObjects } from '@/features/sheetapi/helpers'
import { deleteRows, getAllData, payloadRows, resolveSheetName, updateRows } from '@/features/sheetapi/sheets'

export const GET = v1(async (c, google, query) => {
  const id = c.req.param('id')!, column = c.req.param('column')!, value = c.req.param('value')!
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  const { headerRow, rows } = await getAllData(google, id, sheet)
  const data = rowsToObjects(headerRow, rows, query.get('cast_numbers')?.split(','))
    .filter(row => String(row[column]) === value).map(({ __rowIndex, ...row }) => row)
  return c.json(query.get('single_object') === 'true' && data.length ? data[0] : data)
})

export const PATCH = v1(async (c, google, query) => {
  const body = await c.req.json().catch(() => null)
  const rows = payloadRows(body)
  if (!rows || rows.length !== 1 || Array.isArray(body) || Array.isArray(body?.data) || !Object.keys(rows[0]).length) return c.json({ error: 'Invalid row' }, 400)
  const id = c.req.param('id')!
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  const offset = parseFloat(query.get('tz_offset') ?? '')
  const tz = Number.isFinite(offset) && Math.abs(offset) <= 24 ? offset : await database(c.env).sheetapiTzOffset()
  return c.json(await updateRows(google, id, sheet, c.req.param('column')!, c.req.param('value')!, rows[0], tz))
})

export const DELETE = v1(async (c, google, query) => {
  const id = c.req.param('id')!
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  return c.json(await deleteRows(google, id, sheet, c.req.param('column')!, c.req.param('value')!))
})
