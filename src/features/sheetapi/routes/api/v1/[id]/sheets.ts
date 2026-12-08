import { v1 } from '@/features/sheetapi/auth'

export const GET = v1('read', async (c, google, query, id) => {
  const { sheets } = await google.getSpreadsheet(id)
  return c.json({ sheets: sheets.map(({ properties }) => properties.title) })
})
