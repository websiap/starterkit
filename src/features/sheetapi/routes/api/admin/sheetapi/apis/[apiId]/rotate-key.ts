import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseApiId } from '@/features/sheetapi/contract'
import { apiMissing } from '@/features/sheetapi/management'

export const POST: Handler<Env> = async c => {
  const id = parseApiId(c.req.param('apiId'))
  const result = id && await database(c.env).sheetapiRotateKey(id)
  return result ? c.json(result, 200, { 'Cache-Control': 'no-store' }) : apiMissing(c)
}
