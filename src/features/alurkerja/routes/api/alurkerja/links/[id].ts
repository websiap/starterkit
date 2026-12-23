import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Revokes a link; it stays in the list with its use count. */
export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Tautan tidak ditemukan.' }, 404)
  const result = await database(c.env).alurkerjaRevokeLink(c.get('user').id, id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
