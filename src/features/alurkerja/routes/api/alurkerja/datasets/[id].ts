import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseDataSetInput, parsePositiveId } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID Data Set tidak valid.' }, 400)
  const search = c.req.query('q') || undefined
  const result = await database(c.env).alurkerjaGetDataSet(user.id, id, { search })
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}

export const PUT: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID Data Set tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null)
  const parsed = parseDataSetInput(body)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const result = await database(c.env).alurkerjaSaveDataSet(user.id, parsed.data, id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID Data Set tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaDeleteDataSet(user.id, id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
