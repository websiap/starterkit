import type { Context } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import type { Operation } from './contract'
import { GoogleClient, googleV1 } from './google-auth'

function requestKey(c: Context<Env>, query: URLSearchParams): string | null {
  const header = c.req.header('X-Private-Api-Key')
  if (header !== undefined) return header.trim()
  const authorization = c.req.header('Authorization')
  if (authorization !== undefined) return /^Bearer\s+(.+)$/i.exec(authorization)?.[1]?.trim() ?? ''
  return query.get('key')
}

export function v1(operation: Operation, handler: (c: Context<Env>, google: GoogleClient, query: URLSearchParams, spreadsheetId: string) => Promise<Response>) {
  return googleV1(async c => {
    const apiId = c.req.param('id')!
    const query = new URL(c.req.url).searchParams
    const key = requestKey(c, query)
    const day = new Date(Date.now()).toISOString().slice(0, 10)
    const db = database(c.env)
    const access = await db.sheetapiAuthorize(apiId, operation, key)
    if ('status' in access) return c.json({ error: access.status === 401 ? 'Unauthorized' : access.status === 403 ? 'Forbidden' : access.status === 404 ? 'Not found' : 'Service unavailable' }, access.status)
    const response = await handler(c, new GoogleClient(access.connection), query, access.spreadsheetId)
    if (response.status >= 200 && response.status < 300) c.executionCtx.waitUntil(db.sheetapiRecordUsage(apiId, day).catch(() => {}))
    return response
  })
}

/**
 * Runs `work` when no other call of this app writes to the spreadsheet: its writes read first and then write by row
 * number, so two at once would hit each other's rows. It cannot hold back a person who edits in Google Sheets.
 */
export async function exclusive(c: Context<Env>, spreadsheetId: string, work: () => Promise<Response>): Promise<Response> {
  // The callback runs here, not in the Durable Object. It keeps the outcome, because an error loses its class over RPC.
  let outcome: Promise<Response> | undefined
  await database(c.env).sheetapiExclusive(spreadsheetId, async () => { await (outcome = work()).catch(() => {}) })
  return outcome!
}
