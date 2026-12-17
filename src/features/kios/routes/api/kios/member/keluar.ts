import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { buyerCookie, buyerHash } from '@/features/kios/http'

// Public: ends the buyer's own session, if any.
export const access = 'public'

/** "Keluar". */
export const POST: Handler<Env> = async (c) => {
  await database(c.env).kiosBuyerSignOut(await buyerHash(c))
  buyerCookie(c, null)
  return c.json({ ok: true })
}
