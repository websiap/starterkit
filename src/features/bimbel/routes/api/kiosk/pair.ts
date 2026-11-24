import { setCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isError } from '@/features/bimbel/contract'
import { randomHex, sha256Hex } from '@/features/bimbel/crypto'
import { KIOSK_COOKIE } from '@/features/bimbel/kiosk-cookie'
import { describeAgent } from '@/features/bimbel/kiosk'

export const access = 'public'

/**
 * Asks for a pairing code. The Worker makes the secret (32 random bytes), keeps it in the screen's cookie and passes
 * only its hash to the database. Every call makes a new secret; a secret is never reused.
 */
export const POST: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const secret = randomHex(32)
  const result = await database(c.env).bimbelKioskPair(await sha256Hex(secret), describeAgent(c.req.header('User-Agent') ?? ''))
  if (isError(result)) return c.json({ error: result.error }, result.status as 429 | 400)
  setCookie(c, KIOSK_COOKIE, secret, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 400 * 24 * 60 * 60 })
  return c.json({ status: 'pending', code: result.code, expiresAt: result.expiresAt })
}
