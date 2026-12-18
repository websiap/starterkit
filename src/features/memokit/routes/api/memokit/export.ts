import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => new Response(await database(c.env).memokitExportData(c.get('user').id), {
  headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'content-disposition': 'attachment; filename="memokit.jsonl"', 'cache-control': 'no-store' },
})
