import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { database } from '@/server/db'

/** POST: sends a signed test.ping to the callback URL now and reports the HTTP status (0: no response). */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const result = id && await database(c.env).sendTestPing(c.get('user').id, id)
  return result ? c.json(result) : merchantMissing(c)
}
