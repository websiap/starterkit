import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { ACCOUNT_ID } from '../../../contract'
import { BEARER, rateLimited } from '../../../relay'
import { accountUsage } from '../../../usage'

// POST /api/installer/usage {accountId} with the member's Cloudflare token: that account's resource usage (usage.ts).
// Any account the token reaches: the token decides, as on Cloudflare itself.
export const POST: Handler<Env> = async c => {
  c.header('Cache-Control', 'no-store')
  const limited = await rateLimited(c)
  if (limited) return limited
  const authorization = c.req.header('Authorization') ?? ''
  if (!BEARER.test(authorization)) return c.json({ error: 'Hubungkan akun Cloudflare terlebih dahulu.' }, 401)
  const accountId = (await jsonInput(c))?.accountId
  if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId)) return c.json({ error: 'Akun tidak valid.' }, 400)
  const result = await accountUsage(authorization, accountId)
  if ('error' in result) return c.json({ error: result.error, code: result.code }, result.status)
  return c.json(result)
}
