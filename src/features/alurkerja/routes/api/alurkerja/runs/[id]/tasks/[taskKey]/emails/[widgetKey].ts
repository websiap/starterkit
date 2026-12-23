import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Sends the mail of an email widget. */
export const POST: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  const { taskKey, widgetKey } = c.req.param()
  if (!id || !taskKey || !widgetKey) return c.json({ error: 'Email tidak ditemukan.' }, 404)
  const result = await database(c.env).alurkerjaSendTaskEmail(c.get('user').id, id, taskKey, widgetKey)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
