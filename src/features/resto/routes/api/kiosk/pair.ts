import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey } from '@/features/auth/http'
import { reply } from '@/features/resto/http'
import { keepScreenCookie, newScreenSecret } from '@/features/resto/screen-cookie'
import { sha256Hex } from '@/features/resto/screens'

export const access = 'public'

/** The kiosk asks for a 6-digit pairing code. Issues a fresh httpOnly secret cookie and a code valid for 10 minutes. */
export const POST: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const secret = newScreenSecret()
  const result = await database(c.env).restoRequestPairing(await sha256Hex(secret), clientKey(c))
  if ('error' in result) return reply(c, result)
  keepScreenCookie(c, secret)
  return c.json({ status: 'pending', code: result.code, expiresAt: result.expiresAt })
}
