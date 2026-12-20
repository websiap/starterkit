import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const PUT: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  const rowId = parsePositiveId(c.req.param('rowId'))
  if (!id || !rowId) return c.json({ error: 'ID tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null)
  const raw = body && typeof body === 'object' && !Array.isArray(body)
    ? ((body as Record<string, unknown>).data ?? body)
    : null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return c.json({ error: 'Data baris tidak valid.' }, 400)
  }
  const result = await database(c.env).alurkerjaSaveDataSetRow(user.id, id, raw as Record<string, unknown>, rowId)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  const rowId = parsePositiveId(c.req.param('rowId'))
  if (!id || !rowId) return c.json({ error: 'ID tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaDeleteDataSetRow(user.id, id, rowId)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
