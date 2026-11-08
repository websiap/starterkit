import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { jsonInput } from '@/features/auth/http'
import { parseGobizLogin } from '@/features/gobiz/contract'
import { gobizConfig, passwordLogin } from '@/features/gobiz/client'
import { finishLogin, gobizFailure } from '@/features/gobiz/http'
import { database } from '@/server/db'

/**
 * POST {email, password}: logs in to the GoBiz portal from the Worker, reads the outlets the account can
 * see, and stores the sealed tokens. The password is used for this one request and never stored.
 */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const userId = c.get('user').id
  const db = database(c.env)
  if (!id || !await db.getMerchant(userId, id)) return merchantMissing(c)
  const input = parseGobizLogin(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const limited = await db.hitRateLimit(`gobiz-login:${userId}`, Date.now(), 5)
  if (limited) return c.json({ error: `Terlalu banyak percobaan login. Coba lagi dalam ${limited.retryAfter} detik.` }, 429)
  try {
    return await finishLogin(c, id, input.email, await passwordLogin(input.email, input.password, gobizConfig(c.env)))
  } catch (error) { return gobizFailure(c, error) }
}
