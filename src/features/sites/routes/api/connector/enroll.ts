import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseEnrollInput } from '@/features/sites/contract'
import { sha256 } from '@/features/sites/http'

/** How long the connector needs, after our answer, to store the key it was given. */
const PING_DELAY_MS = 3_000

/**
 * Called by the connector (no session) with the one-time code's token. On success the connector stores the key, and
 * the dashboard checks the connection a moment later with a signed ping: only that makes the site `connected`.
 */
export const POST: Handler<Env> = async c => {
  const input = parseEnrollInput(await jsonInput(c))
  if ('error' in input) return c.json({ error: input.error }, 400)
  const result = await database(c.env).sitesEnroll(await sha256(input.token), input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  c.executionCtx.waitUntil(new Promise(resolve => setTimeout(resolve, PING_DELAY_MS))
    .then(async () => { await database(c.env).sitesPing(null, result.site.id, 'Hubungkan') }))
  return c.json({ ok: true })
}
