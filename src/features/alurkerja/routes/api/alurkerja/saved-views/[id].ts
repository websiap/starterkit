import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parsePositiveId, parseSavedViewInput } from '@/features/alurkerja/contract'

export const PUT: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID tampilan tersimpan tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null)
  const input = parseSavedViewInput(body)
  if (!input) return c.json({ error: 'Input tampilan tersimpan tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaSaveSavedView(user.id, input, id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID tampilan tersimpan tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaDeleteSavedView(user.id, id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
