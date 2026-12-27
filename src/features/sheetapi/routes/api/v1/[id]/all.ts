import { exclusive, v1 } from '@/features/sheetapi/auth'
import { deleteAllRows, resolveSheetName } from '@/features/sheetapi/sheets'

export const DELETE = v1('delete', async (c, google, query, id) => {
  const body = await c.req.json().catch(() => null)
  return exclusive(c, id, async () => {
    const sheet = await resolveSheetName(google, id, query.get('sheet'))
    return c.json(await deleteAllRows(google, id, sheet, body?.with_first_row === true))
  })
})
