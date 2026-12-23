import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Queues a test delivery; its result shows up among the deliveries. */
export const POST: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Webhook tidak ditemukan.' }, 404)
  const result = await database(c.env).alurkerjaPingWebhook(id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
