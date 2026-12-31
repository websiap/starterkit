import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const access = 'public'

/** Customer's own Saldo Pelanggan balance and history (20/page). Private, no-store, session only (TC-52). */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Silakan masuk ke akun pelanggan.' }, 401)
  const rawPage = Number(c.req.query('page') ?? '1')
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const db = database(c.env)
  const data = await db.shopkitStoreBalance(hash, page)
  if (!data) {
    if (!await db.shopkitBalanceEnabled()) return notFound(c, 'Halaman')
    return c.json({ error: 'Silakan masuk ke akun pelanggan.' }, 401)
  }
  return c.json(data)
}
