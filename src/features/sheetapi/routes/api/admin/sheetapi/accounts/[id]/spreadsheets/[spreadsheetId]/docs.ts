import { database } from '@/server/db'
import { spreadsheetDocs } from '@/features/sheetapi/docs-markdown'
import { accountGoogle } from '@/features/sheetapi/management'

export const GET = accountGoogle(async (c, google) => c.json(await spreadsheetDocs(
  google, c.req.param('spreadsheetId')!, new URL(c.req.url).origin, await database(c.env).sheetapiTzOffset(),
)))
