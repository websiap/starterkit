import { v1 } from '@/features/sheetapi/auth'

export const GET = v1(async (c, google) => {
  const spreadsheets = await google.listSpreadsheets()
  return c.json({ spreadsheets, total: spreadsheets.length })
})
