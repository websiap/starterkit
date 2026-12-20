import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { LibraryScope } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const rawScope = c.req.query('scope')
  const scope: LibraryScope | undefined = rawScope === 'org' || rawScope === 'private' ? rawScope : undefined
  const includeArchived = c.req.query('archived') === '1'
  const search = c.req.query('q') || undefined
  const res = await database(c.env).alurkerjaListLibrary(c.get('user').id, { scope, includeArchived, search })
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}
