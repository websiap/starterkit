import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseTokenInput } from '@/features/cf/contract'
import { checkToken } from '@/features/cf/tokens'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cfListTokens())

/** Checks the pasted token with Cloudflare, then stores it sealed with the accounts it reaches. */
export const POST: Handler<Env> = async (c) => {
  const input = parseTokenInput(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const checked = await checkToken(c.env, input.token)
  if (!checked.ok) return c.json({ error: checked.error }, checked.status)
  const result = await database(c.env).cfAddToken(input.label, checked)
  return result.ok ? c.json({ token: result.token, skipped: result.skipped }, 201) : c.json({ error: result.error }, result.status)
}
