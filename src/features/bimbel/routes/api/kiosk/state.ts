import { getCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sha256Hex } from '@/features/bimbel/crypto'
import { KIOSK_COOKIE } from '@/features/bimbel/kiosk-cookie'

// The kiosk screen has no account: the cookie it holds opens this call and nothing else. A screen with no cookie, or
// one the server does not know (revoked, or a request that expired), is told to ask for a code.
export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const secret = getCookie(c, KIOSK_COOKIE)
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return c.json({ status: 'new' })
  return c.json(await database(c.env).bimbelKioskState(await sha256Hex(secret)))
}
