import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { productMissing } from '@/features/feedback/http'
import { VISITOR_PATH } from '@/features/feedback/live'
import { verifyTicket } from '@/features/feedback/sso'

export const access = 'public'

/** `?ticket=`: the widget's live WebSocket (same origin: the widget runs in the deploy's own iframe). */
export const GET: Handler<Env> = async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Asal koneksi tidak diizinkan.' }, 403)
  const product = await database(c.env).feedbackPublicProduct(c.req.param('slug') ?? '')
  if (!product) return productMissing(c)
  const visitorId = await verifyTicket(c.env, product.id, c.req.query('ticket') ?? '')
  if (visitorId === null) return c.json({ error: 'Tiket tidak sah atau kedaluwarsa.' }, 401)
  return database(c.env).fetch(new Request(new URL(VISITOR_PATH, c.req.url), {
    headers: { Upgrade: 'websocket', 'X-Feedback-Product': String(product.id), 'X-Feedback-Visitor-Id': String(visitorId) },
  }))
}
