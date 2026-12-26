import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { can } from '@/features/shopkit/permissions'
import type { HomeView } from '@/features/shopkit/report'
import { accessOf } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Home's figures: sales today and this week, orders needing action, and whether delivery is set up; each null for staff who may not see it. */
export const GET: Handler<Env> = async (c) => {
  const access = await accessOf(c)
  const sales = can(access, 'report.sales'), orders = can(access, 'order.view')
  const figures = sales || orders ? await database(c.env).shopkitHomeFigures() : null
  const delivery = can(access, 'settings.shipping') ? await database(c.env).shopkitDeliveryNeeds() : null
  return c.json({ today: sales ? figures!.today : null, week: sales ? figures!.week : null, needs: orders ? figures!.needs : null, delivery } satisfies HomeView)
}
