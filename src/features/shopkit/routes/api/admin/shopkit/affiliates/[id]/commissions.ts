import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseAffiliatePage } from '@/features/shopkit/affiliate-contract'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** One affiliate's commission balance and paged ledger entries (`affiliate.view`). */
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id) || id < 1) return invalidRequest(c)
  const page = parseAffiliatePage(new URL(c.req.url).searchParams.get('page'))
  const result = await database(c.env).shopkitAffiliateCommissions(id, page)
  return result ? c.json(result) : notFound(c, 'Anggota afiliasi')
}
