import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { jsonInput } from '@/features/auth/http'
import { parseGobizLogin } from '@/features/gobiz/contract'
import { DEFAULT_APP_VERSION, GobizError, listOutlets, passwordLogin } from '@/features/gobiz/client'
import { database } from '@/server/db'
import { seal } from '@/server/crypto'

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
    const tokens = await passwordLogin(input.email, input.password, c.env.GOBIZ_APP_VERSION || DEFAULT_APP_VERSION)
    const outlets = await listOutlets(tokens.access_token)
    if (outlets === 'unauthorized') return c.json({ error: 'GoBiz menolak sesi baru ini. Coba login lagi.' }, 502)
    if (!outlets.length) return c.json({ error: 'Akun GoBiz ini tidak punya outlet.' }, 400)
    const connection = await db.saveGobizSession(userId, id, input.email, await seal(c.env.DATA_KEY, tokens.access_token),
      tokens.refresh_token ? await seal(c.env.DATA_KEY, tokens.refresh_token) : null, outlets)
    return connection ? c.json({ connection }) : merchantMissing(c)
  } catch (error) {
    if (error instanceof GobizError) return c.json({ error: error.message }, 502)
    throw error
  }
}
