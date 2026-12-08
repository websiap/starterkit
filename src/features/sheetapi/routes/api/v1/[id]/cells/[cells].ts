import { v1 } from '@/features/sheetapi/auth'
import { resolveSheetName, sheetRange } from '@/features/sheetapi/sheets'

export const GET = v1(async (c, google, query) => {
  const id = c.req.param('id')!
  const cells = c.req.param('cells')!.split(',')
  if (!cells.every(cell => /^\$?[A-Z]+\$?[1-9]\d*$/i.test(cell))) return c.json({ error: 'Invalid cell reference' }, 400)
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  const { valueRanges } = await google.batchGetValues(id, cells.map(cell => sheetRange(sheet, cell)))
  return c.json(Object.fromEntries(cells.map((cell, i) => [cell, valueRanges[i]?.values?.[0]?.[0] ?? null])))
})
