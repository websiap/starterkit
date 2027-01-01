import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Pelanggan > Afiliasi > Pencairan (`affiliate.payout`): payable candidates up to last day of last month. */
export const GET: Handler<Env> = async (c) => {
  const page = Math.max(1, Number.parseInt(new URL(c.req.url).searchParams.get('page') ?? '1', 10) || 1)
  return c.json(await database(c.env).shopkitListPayoutCandidates(page))
}
