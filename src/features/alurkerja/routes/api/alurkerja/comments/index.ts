import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isCommentEntityType, parseCommentInput, parsePositiveId } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const entityType = c.req.query('entityType')
  const entityId = parsePositiveId(c.req.query('entityId'))
  if (!isCommentEntityType(entityType) || !entityId) {
    return c.json({ error: 'Permintaan komentar tidak valid.' }, 400)
  }
  const result = await database(c.env).alurkerjaListComments(user.id, entityType, entityId)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const body = await c.req.json().catch(() => null)
  const input = parseCommentInput(body)
  if (!input) return c.json({ error: 'Komentar wajib diisi (maksimal 4.000 karakter).' }, 400)
  const result = await database(c.env).alurkerjaAddComment(user.id, input)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data, 201)
}
