import { accountGoogle } from '@/features/sheetapi/management'

export const GET = accountGoogle(async (c, google) => {
  const spreadsheets = await google.listSpreadsheets()
  return c.json({ spreadsheets, total: spreadsheets.length })
})
