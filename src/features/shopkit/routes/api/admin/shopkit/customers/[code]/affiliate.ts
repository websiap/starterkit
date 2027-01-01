import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { can } from '@/features/shopkit/permissions'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Admin customer detail (`/admin/customer/:code/detail`): affiliate status card (`affiliate.view`). */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? ''
  if (!code) return c.json({ affiliate: null })
  const access = await accessOf(c)
  const fullBank = can(access, 'affiliate.payout')
  const affiliate = await database(c.env).shopkitGetAffiliateByCustomer(code, fullBank)
  return c.json({ affiliate })
}
