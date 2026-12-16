import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderOrder } from '@/features/kios/site/render'

/** The buyer's order page: `/pesanan/:number?s=<secret>` (SPEC 10). */
export const GET: Handler<Env> = (c) => renderOrder(c, c.req.param('number') ?? '', c.req.query('s') ?? '')
