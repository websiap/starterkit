import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Kunci API tidak ditemukan.' }, 404)
  const result = await database(c.env).alurkerjaRevokeApiKey(c.get('user').id, id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
