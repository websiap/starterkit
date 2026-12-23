import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { parseScheduleInput } from '@/features/alurkerja/contract-automation'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const PUT: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Jadwal tidak ditemukan.' }, 404)
  const input = parseScheduleInput(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  const result = await database(c.env).alurkerjaSaveSchedule(c.get('user').id, input.data, id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Jadwal tidak ditemukan.' }, 404)
  const result = await database(c.env).alurkerjaDeleteSchedule(c.get('user').id, id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
