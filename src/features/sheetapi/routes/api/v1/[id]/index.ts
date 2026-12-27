import { database } from '@/server/db'
import { exclusive, v1 } from '@/features/sheetapi/auth'
import { rowsToObjects, shuffleArray, sortRows } from '@/features/sheetapi/helpers'
import { appendRows, getAllData, pageRows, payloadRows, resolveSheetName } from '@/features/sheetapi/sheets'

export const GET = v1('read', async (c, google, query, id) => {
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  const { headerRow, rows } = await getAllData(google, id, sheet)
  const cast = query.get('cast_numbers')?.split(',')
  const data = rowsToObjects(headerRow, rows, cast)
  const sort = query.get('sort_by')
  if (sort) {
    const order = query.get('sort_order')
    if (order === 'random') shuffleArray(data)
    else sortRows(data, sort, cast?.includes(sort) ?? false, order === 'desc')
  }
  const result = pageRows(data, query)
  return c.json(query.get('single_object') === 'true' && result.length ? result[0] : result)
})

export const POST = v1('create', async (c, google, query, id) => {
  const rows = payloadRows(await c.req.json().catch(() => null))
  if (!rows || !rows.some(row => Object.keys(row).length)) return c.json({ error: 'Invalid rows' }, 400)
  const offset = parseFloat(query.get('tz_offset') ?? '')
  const tz = Number.isFinite(offset) && Math.abs(offset) <= 24 ? offset : await database(c.env).sheetapiTzOffset()
  return exclusive(c, id, async () => {
    const sheet = await resolveSheetName(google, id, query.get('sheet'))
    return c.json(await appendRows(google, id, sheet, rows, tz), 201)
  })
})
