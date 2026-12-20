import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePageSaveInput, type LibraryScope } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const rawScope = c.req.query('scope')
  const scope: LibraryScope | undefined = rawScope === 'org' || rawScope === 'private' ? rawScope : undefined
  const includeArchived = c.req.query('archived') === '1'
  const search = c.req.query('q') || undefined
  const res = await database(c.env).alurkerjaListPages(c.get('user').id, { scope, includeArchived, search })
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const parsed = parsePageSaveInput(body)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const res = await database(c.env).alurkerjaSavePage(c.get('user').id, parsed.data)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data, 201)
}
