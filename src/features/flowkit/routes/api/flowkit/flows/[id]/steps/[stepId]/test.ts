import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isPlainObject, type JsonValue, type WebhookRequestPayload } from '@/features/flowkit/contract'

const parseId = (raw: string | undefined) => {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const flowId = parseId(c.req.param('id'))
  const stepId = parseId(c.req.param('stepId'))
  if (!flowId || !stepId) return c.json({ error: 'Langkah tidak ditemukan.' }, 404)

  const body = await c.req.json().catch(() => null)
  let sampleRequest: WebhookRequestPayload | undefined
  if (isPlainObject(body) && body.sampleBody !== undefined) {
    const serialized = JSON.stringify(body.sampleBody)
    sampleRequest = {
      method: typeof body.method === 'string' ? body.method : 'POST',
      headers: isPlainObject(body.headers) ? Object.fromEntries(Object.entries(body.headers).map(([k, v]) => [k.toLowerCase(), String(v)])) : {},
      query: isPlainObject(body.query) ? Object.fromEntries(Object.entries(body.query).map(([k, v]) => [k, String(v)])) : {},
      body: (serialized ? JSON.parse(serialized) : null) as JsonValue,
      rawBody: serialized ?? '',
    }
  }

  const result = await database(c.env).flowkitTestStep(user.id, flowId, stepId, sampleRequest)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result)
}
