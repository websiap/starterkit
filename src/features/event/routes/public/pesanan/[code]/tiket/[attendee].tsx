import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, publicPage } from '@/features/event/site/Document'

/** One ticket with its QR code, or every ticket of the order (`semua`), ready to print. */
export const GET: Handler<Env> = (c) => publicPage(c, { title: 'Tiket', path: `/pesanan/${c.req.param('code')}/tiket/${c.req.param('attendee')}`, noindex: true },
  <Island page="ticket"><p class="py-16 text-center text-muted-foreground">Memuat tiket…</p></Island>, { page: 'ticket', data: {} })
