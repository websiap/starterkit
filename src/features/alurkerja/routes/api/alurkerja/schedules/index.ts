import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { parseScheduleInput } from '@/features/alurkerja/contract-automation'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).alurkerjaListSchedules(c.get('user').id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

export const POST: Handler<Env> = async (c) => {
  const input = parseScheduleInput(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  const result = await database(c.env).alurkerjaSaveSchedule(c.get('user').id, input.data, null)
  return result.ok ? c.json(result.data, 201) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
