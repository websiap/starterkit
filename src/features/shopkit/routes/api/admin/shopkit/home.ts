import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { can } from '@/features/shopkit/permissions'
import type { HomeView } from '@/features/shopkit/report'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Home's figures: sales today and this week, orders needing action, delivery setup, and waiting redemptions when points are on or requests wait. */
export const GET: Handler<Env> = async (c) => {
  const access = await accessOf(c)
  const db = database(c.env)
  const sales = can(access, 'report.sales'), orders = can(access, 'order.view')
  const figures = sales || orders ? await db.shopkitHomeFigures() : null
  const delivery = can(access, 'settings.shipping') ? await db.shopkitDeliveryNeeds() : null
  const view: HomeView = { today: sales ? figures!.today : null, week: sales ? figures!.week : null, needs: orders ? figures!.needs : null, delivery }
  if (can(access, 'point.view')) {
    const [on, use, open, waiting] = await Promise.all([db.shopkitPointsEnabled(), db.shopkitPointsUse(), db.shopkitHasOpenRedemption(), db.shopkitRedemptionsWaiting()])
    if ((on && use !== 'balance') || open) view.redemptionsWaiting = waiting
  }
  if (can(access, 'affiliate.payout')) {
    const waiting = await db.shopkitPayoutReminderCount()
    if (waiting !== null) view.payoutsWaiting = waiting
  }
  return c.json(view)
}
