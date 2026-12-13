import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { keepScreenCookie, screenHash, screenSecret } from '@/features/resto/screen-cookie'

export const access = 'public'

/** Returns whether this kiosk device is new, waiting for approval, or paired. Renews the cookie while paired. */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const state = await database(c.env).restoScreenState(await screenHash(c))
  const secret = screenSecret(c)
  if (state.status === 'paired' && secret) keepScreenCookie(c, secret)
  return c.json(state)
}
