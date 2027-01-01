import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseAffiliatePage } from '@/features/shopkit/affiliate-contract'
import { customerHash } from '@/features/shopkit/http'
import { database } from '@/server/db'

export const access = 'public'

/** Storefront `/akun/afiliasi` paginated staff adjustments (`Penyesuaian`, strictly own rows, no actor). */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const page = parseAffiliatePage(new URL(c.req.url).searchParams.get('page'))
  const res = await database(c.env).shopkitStoreAffiliateAdjustments(await customerHash(c), page)
  if (!res) return c.json({ error: 'Tidak ditemukan.' }, 404)
  return c.json(res)
}
