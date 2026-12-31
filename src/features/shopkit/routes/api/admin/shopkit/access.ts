import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** What the signed-in staff account may do and whether Paket B points/redemptions/balance/affiliates are open; the admin hides the rest. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [access, on, use, open, balOn, balHeld, balUsed, affOn, affAny] = await Promise.all([
    accessOf(c), db.shopkitPointsEnabled(), db.shopkitPointsUse(), db.shopkitHasOpenRedemption(),
    db.shopkitBalanceEnabled(), db.shopkitHasPositiveBalance(), db.shopkitHasBalanceEverUsed(),
    db.shopkitAffiliateEnabled(), db.shopkitHasAnyAffiliate(),
  ])
  return c.json({
    ...access,
    pointsOn: on, pointsOpen: (on && use !== 'balance') || open,
    balanceOn: balOn, hasBalance: balHeld, balanceUsed: balUsed,
    affiliateOn: affOn, affiliateOpen: affOn || affAny,
  })
}
