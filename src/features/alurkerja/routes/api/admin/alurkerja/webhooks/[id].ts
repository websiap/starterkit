import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { parseWebhookInput } from '@/features/alurkerja/contract-automation'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The last deliveries of the webhook. */
export const GET: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  return c.json(id ? await database(c.env).alurkerjaListDeliveries(id) : [])
}

export const PUT: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Webhook tidak ditemukan.' }, 404)
  const input = parseWebhookInput(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  const result = await database(c.env).alurkerjaSaveWebhook(c.get('user').id, input.data, { id })
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'Webhook tidak ditemukan.' }, 404)
  const result = await database(c.env).alurkerjaDeleteWebhook(c.get('user').id, id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
