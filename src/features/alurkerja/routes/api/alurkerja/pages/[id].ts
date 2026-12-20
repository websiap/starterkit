import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePageSaveInput, parsePositiveId } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID halaman tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaGetPage(c.get('user').id, id)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

export const PUT: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID halaman tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null)
  const parsed = parsePageSaveInput(body)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const res = await database(c.env).alurkerjaSavePage(c.get('user').id, parsed.data, id)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

export const PATCH: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID halaman tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null) as { archived?: unknown } | null
  if (!body || typeof body.archived !== 'boolean') {
    return c.json({ error: 'Status arsip tidak valid.' }, 400)
  }
  const res = await database(c.env).alurkerjaArchivePage(c.get('user').id, id, body.archived)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}
