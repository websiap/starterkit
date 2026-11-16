import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { hmacSha256Hex, safeEqual, sha256Hex, unseal } from '@/features/gb/crypto'

// The kriskris-compatible external API (/api/v1/external/*). It is called server-to-server, so the
// session, Origin, and Content-Type rules of the dashboard API do not apply (see src/index.tsx).
// Responses use the kriskris envelope: {ok: true, data} or {ok: false, error[, data]}.

export const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000

export const ok = (c: Context<Env>, data: unknown, status: 200 | 201 = 200) => c.json({ ok: true, data }, status)
export const fail = (c: Context<Env>, status: 400 | 401 | 404 | 422 | 429 | 500, error: string, data?: Record<string, unknown>) =>
  c.json(data ? { ok: false, error, data } : { ok: false, error }, status)

/** The five-line string a request signs: timestamp, METHOD, path, raw query ('' when none), hex(sha256(body)). */
export async function canonicalRequest(timestamp: string, method: string, path: string, query: string, body: string) {
  return [timestamp, method.toUpperCase(), path, query, await sha256Hex(body)].join('\n')
}

export const apiKeyHash = (apiKey: string) => sha256Hex(`qris-bridge:api-key:${apiKey}`)

export type ExternalCaller = { merchantId: string; body: string }

/**
 * Verifies X-API-Key, X-Kriskris-Timestamp (RFC 3339, within ±5 minutes) and X-Kriskris-Signature
 * (`v1=` + HMAC-SHA256 of the canonical string with the API secret), then counts the request against
 * the key's rate limit. Returns the caller or the error response to send.
 */
export async function externalCaller(c: Context<Env>): Promise<ExternalCaller | Response> {
  const body = await c.req.text()
  const apiKey = c.req.header('X-API-Key') ?? ''
  const db = database(c.env)
  const merchant = apiKey ? await db.gbMerchantForApiKey(await apiKeyHash(apiKey)) : null
  if (!merchant) return fail(c, 401, 'invalid_api_key')

  const timestamp = c.req.header('X-Kriskris-Timestamp') ?? ''
  const time = /^\d{4}-\d{2}-\d{2}T/.test(timestamp) ? Date.parse(timestamp) : NaN
  if (Number.isNaN(time) || Math.abs(Date.now() - time) > SIGNATURE_TOLERANCE_MS) return fail(c, 401, 'timestamp_out_of_range')

  const url = new URL(c.req.url)
  const canonical = await canonicalRequest(timestamp, c.req.method, url.pathname, url.search.slice(1), body)
  const expected = 'v1=' + await hmacSha256Hex(await unseal(c.env.DATA_KEY, merchant.api_secret_sealed), canonical)
  if (!safeEqual((c.req.header('X-Kriskris-Signature') ?? '').trim(), expected)) return fail(c, 401, 'invalid_signature')

  const limited = await db.gbHitRateLimit(`api:${merchant.id}`, Date.now())
  if (limited) {
    c.header('Retry-After', String(limited.retryAfter))
    return fail(c, 429, 'rate_limited', { retry_after: limited.retryAfter })
  }
  return { merchantId: merchant.id, body }
}
