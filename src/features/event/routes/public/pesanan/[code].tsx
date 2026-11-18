import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, publicPage } from '@/features/event/site/Document'

/** The buyer's order page (step 4), reached by its private link (`?t=`). */
export const GET: Handler<Env> = (c) => publicPage(c, { title: 'Pesanan', path: `/pesanan/${c.req.param('code')}`, noindex: true },
  <Island page="order"><p class="py-16 text-center text-muted-foreground">Memuat pesanan…</p></Island>, { page: 'order', data: {} })
