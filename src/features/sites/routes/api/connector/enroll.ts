import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseEnrollInput } from '@/features/sites/contract'
import { sha256 } from '@/features/sites/http'

/**
 * Called by the connector (no session) with the one-time code's token. On success the connector stores the key, and
 * a queued ping checks the connection a moment later: only its answer makes the site `connected`.
 */
export const POST: Handler<Env> = async c => {
  const input = parseEnrollInput(await jsonInput(c))
  if ('error' in input) return c.json({ error: input.error }, 400)
  const result = await database(c.env).sitesEnroll(await sha256(input.token), input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ ok: true })
}
