import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, missing } from '@/features/posjaga/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const report = id && await database(c.env).posjagaReport(id, c.get('user').id)
  return report ? c.json(report) : missing(c)
}
