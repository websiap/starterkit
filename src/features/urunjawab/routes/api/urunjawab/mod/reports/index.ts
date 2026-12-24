import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isFail } from '../../../../../contract'
import { reply } from '../../../../../http'

export const GET: Handler<Env> = async c => {
  const items = await database(c.env).urunjawabReports(c.get('user').id)
  return reply(c, isFail(items) ? items : { items })
}
