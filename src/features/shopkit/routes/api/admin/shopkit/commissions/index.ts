import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseAffiliatePage } from '@/features/shopkit/affiliate-contract'
import { can } from '@/features/shopkit/permissions'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Pelanggan > Afiliasi > Komisi (`affiliate.view`). Buyer name/region are sent ONLY when caller also holds `order.view`. */
export const GET: Handler<Env> = async (c) => {
  const access = await accessOf(c)
  const includeBuyer = can(access, 'order.view')
  const url = new URL(c.req.url)
  const page = parseAffiliatePage(url.searchParams.get('page'))
  const state = url.searchParams.get('state') ?? 'all'
  const affiliateCode = url.searchParams.get('affiliate') ?? ''
  return c.json(await database(c.env).shopkitListCommissions({ state, affiliateCode, page, includeBuyer }))
}
