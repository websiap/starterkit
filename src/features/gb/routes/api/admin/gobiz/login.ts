import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseGobizLogin } from '@/features/gb/gobiz/contract'
import { passwordLogin } from '@/features/gb/gobiz/client'
import { finishLogin, gobizFailure } from '@/features/gb/gobiz/http'
import { database } from '@/server/db'

/**
 * POST {email, password}: logs in to the GoBiz portal from the Worker, reads the outlets the account can
 * see, and stores the sealed tokens. The password is used for this one request and never stored.
 */
export const POST: Handler<Env> = async (c) => {
  const db = database(c.env)
  const input = parseGobizLogin(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const limited = await db.gbHitRateLimit('gobiz-login', Date.now(), 5)
  if (limited) return c.json({ error: `Terlalu banyak percobaan login. Coba lagi dalam ${limited.retryAfter} detik.` }, 429)
  try {
    return await finishLogin(c, input.email, await passwordLogin(input.email, input.password, await db.gbGobizConfig()))
  } catch (error) { return gobizFailure(c, error) }
}
