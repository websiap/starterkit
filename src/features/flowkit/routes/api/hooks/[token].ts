// External webhook receiver under `serverApi: { prefix: '/api/hooks', cors: true }`.
// Skips starter session/Origin/JSON checks; authenticates via unguessable `hook_token` and optional secret/HMAC.
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import type { JsonValue, WebhookRequestPayload } from '@/features/flowkit/contract'

const MAX_WEBHOOK_BYTES = 512 * 1024

async function readWebhookPayload(c: Context<Env>): Promise<{ payload: WebhookRequestPayload } | { error: string; status: 413 }> {
  const rawBody = c.req.method === 'GET' || c.req.method === 'HEAD' ? '' : await c.req.text()
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    return { error: 'Payload exceeds 512 KiB limit.', status: 413 }
  }

  const headers: Record<string, string> = {}
  c.req.raw.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value
  })

  const query: Record<string, string> = {}
  const url = new URL(c.req.url)
  url.searchParams.forEach((value, key) => {
    query[key] = value
  })

  const contentType = (headers['content-type'] ?? '').toLowerCase()
  let body: JsonValue = rawBody ? rawBody : {}
  if (rawBody) {
    if (contentType.includes('application/json')) {
      try { body = JSON.parse(rawBody) as JsonValue } catch { body = rawBody }
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const form: Record<string, string> = {}
      new URLSearchParams(rawBody).forEach((v, k) => { form[k] = v })
      body = form
    }
  }

  return {
    payload: {
      method: c.req.method,
      headers,
      query,
      body,
      rawBody,
    },
  }
}

async function handle(c: Context<Env>) {
  const token = c.req.param('token')
  if (!token) return c.json({ ok: false, error: 'Missing webhook token.' }, 404)

  const parsed = await readWebhookPayload(c)
  if ('error' in parsed) return c.json({ ok: false, error: parsed.error }, parsed.status)

  const result = await database(c.env).flowkitHandleWebhook(token, parsed.payload)
  for (const [k, v] of Object.entries(result.headers)) {
    c.header(k, v)
  }
  const status = result.statusCode as ContentfulStatusCode
  if (typeof result.body === 'string') {
    return c.body(result.body, status)
  }
  return c.json(result.body, status)
}

export const GET = handle
export const POST = handle
export const PUT = handle
export const PATCH = handle
export const DELETE = handle
