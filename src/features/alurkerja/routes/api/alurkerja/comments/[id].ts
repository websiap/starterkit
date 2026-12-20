import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID komentar tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaDeleteComment(user.id, id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}
