import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId, parseStandaloneTaskInput } from '@/features/alurkerja/contract'

export const PATCH: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID tugas tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null)
  const input = parseStandaloneTaskInput(body)
  if (!input) return c.json({ error: 'Data tugas tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaSaveStandaloneTask(c.get('user').id, input, id)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID tugas tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaDeleteStandaloneTask(c.get('user').id, id)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}
