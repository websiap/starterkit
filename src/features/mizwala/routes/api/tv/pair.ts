import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey } from '@/features/auth/http'
import { keepScreenCookie, newScreenSecret } from '@/features/mizwala/screen-cookie'
import { sha256Hex } from '@/features/mizwala/screens'

export const access = 'public'

/** The TV asks for a pairing code. Every request makes a new secret (cookie) and a new code; old ones just expire. */
export const POST: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const secret = newScreenSecret()
  const result = await database(c.env).mizwalaRequestPairing(await sha256Hex(secret), clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status)
  keepScreenCookie(c, secret)
  return c.json({ status: 'pending', code: result.code, expiresAt: result.expiresAt })
}
