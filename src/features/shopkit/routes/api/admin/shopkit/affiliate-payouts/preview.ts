import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseAffiliatePage } from '@/features/shopkit/affiliate-contract'
import { database } from '@/server/db'

/** Pelanggan > Afiliasi > Pencairan (`affiliate.payout`): payable candidates up to last day of last month. */
export const GET: Handler<Env> = async (c) => {
  const page = parseAffiliatePage(new URL(c.req.url).searchParams.get('page'))
  return c.json(await database(c.env).shopkitListPayoutCandidates(page))
}
