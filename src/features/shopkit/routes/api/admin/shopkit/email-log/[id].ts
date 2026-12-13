import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const mail = Number.isSafeInteger(id) && id > 0 ? await database(c.env).shopkitGetEmailLog(id) : null
  return mail ? c.json(mail) : notFound(c, 'Email')
}
