import { database } from '@/server/db'
import { v1 } from '@/features/sheetapi/auth'
import { rowsToObjects, shuffleArray } from '@/features/sheetapi/helpers'
import { appendRows, getAllData, pageRows, payloadRows, resolveSheetName } from '@/features/sheetapi/sheets'

export const GET = v1(async (c, google, query) => {
  const id = c.req.param('id')!
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  const { headerRow, rows } = await getAllData(google, id, sheet)
  const data = rowsToObjects(headerRow, rows, query.get('cast_numbers')?.split(','))
  const sort = query.get('sort_by')
  if (sort) {
    const order = query.get('sort_order')
    if (order === 'random') shuffleArray(data)
    else data.sort((a, b) => {
      const left = String(a[sort] ?? ''), right = String(b[sort] ?? '')
      return (left < right ? -1 : left > right ? 1 : 0) * (order === 'desc' ? -1 : 1)
    })
  }
  const result = pageRows(data, query)
  return c.json(query.get('single_object') === 'true' && result.length ? result[0] : result)
})

export const POST = v1(async (c, google, query) => {
  const rows = payloadRows(await c.req.json().catch(() => null))
  if (!rows || !rows.some(row => Object.keys(row).length)) return c.json({ error: 'Invalid rows' }, 400)
  const id = c.req.param('id')!
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  const offset = parseFloat(query.get('tz_offset') ?? '')
  const tz = Number.isFinite(offset) && Math.abs(offset) <= 24 ? offset : await database(c.env).sheetapiTzOffset()
  return c.json(await appendRows(google, id, sheet, rows, tz), 201)
})
