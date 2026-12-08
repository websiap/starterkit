import { v1 } from '@/features/sheetapi/auth'
import { getAllData, resolveSheetName } from '@/features/sheetapi/sheets'

export const GET = v1('read', async (c, google, query, id) => {
  const { rows } = await getAllData(google, id, await resolveSheetName(google, id, query.get('sheet')))
  return c.json({ rows: rows.length })
})
