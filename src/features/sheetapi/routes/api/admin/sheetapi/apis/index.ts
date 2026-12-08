import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseSpreadsheetUrl } from '@/features/sheetapi/contract'
import { GoogleClient } from '@/features/sheetapi/google-auth'
import { connectionChanged, googleFailure, googleSetup } from '@/features/sheetapi/management'

export const GET: Handler<Env> = async c => c.json(await database(c.env).sheetapiApiPage(new URL(c.req.url).search))

export const POST: Handler<Env> = async c => {
  const input = await jsonInput(c) as { url?: unknown } | null
  const id = parseSpreadsheetUrl(input?.url)
  if (!id) return c.json({ error: 'Masukkan URL Google Spreadsheet yang valid.' }, 400)
  const db = database(c.env)
  const connection = await db.sheetapiGoogleConnection()
  if (!connection) return googleSetup(c)
  let name: string
  try {
    const sheet = await new GoogleClient(connection).spreadsheetTitle(id)
    name = sheet.properties.title
  } catch (error) {
    return googleFailure(c, error, { id, email: connection.credentials.client_email })
  }
  const result = await db.sheetapiCreateApi(id, name, connection.revision)
  if ('api' in result) return c.json(result, 201, { 'Cache-Control': 'no-store' })
  if (result.error === 'connection_changed') return connectionChanged(c)
  return c.json({ error: 'Spreadsheet ini sudah punya API.', code: 'duplicate', api_id: result.api_id }, 409)
}
