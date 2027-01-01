import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const access = 'public'

/** Storefront `/akun/afiliasi` paginated payouts (strictly own rows, masked bank, no internal note/actor). */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const page = Math.max(1, Number.parseInt(new URL(c.req.url).searchParams.get('page') ?? '1', 10) || 1)
  const res = await database(c.env).shopkitStoreAffiliatePayouts(await customerHash(c), page)
  if (!res) return c.json({ error: 'Tidak ditemukan.' }, 404)
  return c.json(res)
}
