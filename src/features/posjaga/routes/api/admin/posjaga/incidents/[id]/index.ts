import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, missing } from '@/features/posjaga/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const incident = id && await database(c.env).posjagaIncident(id)
  return incident ? c.json(incident) : missing(c)
}
