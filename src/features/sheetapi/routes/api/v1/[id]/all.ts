import { v1 } from '@/features/sheetapi/auth'
import { deleteAllRows, resolveSheetName } from '@/features/sheetapi/sheets'

export const DELETE = v1(async (c, google, query) => {
  const id = c.req.param('id')!
  const body = await c.req.json().catch(() => null)
  const sheet = await resolveSheetName(google, id, query.get('sheet'))
  return c.json(await deleteAllRows(google, id, sheet, body?.with_first_row === true))
})
