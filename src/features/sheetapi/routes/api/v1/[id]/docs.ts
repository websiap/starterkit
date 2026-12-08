import { database } from '@/server/db'
import { v1 } from '@/features/sheetapi/auth'
import { spreadsheetDocs } from '@/features/sheetapi/docs-markdown'

export const GET = v1(async (c, google) => {
  const { markdown } = await spreadsheetDocs(google, c.req.param('id')!, new URL(c.req.url).origin, await database(c.env).sheetapiTzOffset())
  return c.body(markdown, 200, { 'Content-Type': 'text/markdown; charset=utf-8' })
}, true)
