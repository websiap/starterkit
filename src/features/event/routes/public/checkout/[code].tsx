import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, publicPage } from '@/features/event/site/Document'

/** Checkout steps 2 and 3 for an order (`?t=` is its secret token). All in the island: the order loads there. */
export const GET: Handler<Env> = (c) => publicPage(c, { title: 'Checkout', path: `/checkout/${c.req.param('code')}`, noindex: true },
  <Island page="checkout"><p class="py-16 text-center text-muted-foreground">Memuat pesanan…</p></Island>, { page: 'checkout', data: {} })
