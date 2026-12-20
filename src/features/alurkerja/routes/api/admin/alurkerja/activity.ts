import type { Handler } from 'hono'
import { database } from '@/server/db'
import { parseListQuery } from '@/server/list'
import type { Env } from '@/server/types'
import { ACTIVITY_LIST_SPEC } from '@/features/alurkerja/activity'

export const GET: Handler<Env> = async (c) => {
  const params = new URL(c.req.url).searchParams
  const state = parseListQuery(params, ACTIVITY_LIST_SPEC)
  const page = await database(c.env).alurkerjaListActivityLog(state)
  return c.json(page)
}
