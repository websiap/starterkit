import { v1 } from '@/features/sheetapi/auth'

export const GET = v1(async (c, google) => {
  const { sheets } = await google.getSpreadsheet(c.req.param('id')!)
  return c.json({ sheets: sheets.map(({ properties }) => properties.title) })
})
