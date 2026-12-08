import { v1 } from '@/features/sheetapi/auth'
import { getAllData, resolveSheetName } from '@/features/sheetapi/sheets'

export const GET = v1(async (c, google, query) => {
  const id = c.req.param('id')!
  const { rows } = await getAllData(google, id, await resolveSheetName(google, id, query.get('sheet')))
  return c.json({ rows: rows.length })
})
