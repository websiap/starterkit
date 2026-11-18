import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, publicPage } from '@/features/event/site/Document'

/** The check-in app for one list (phone-first). It signs in, scans, searches, and counts inside the island. */
export const GET: Handler<Env> = (c) => publicPage(c, { title: 'Check-in', path: `/checkin/${c.req.param('code')}`, noindex: true },
  <Island page="checkin"><p class="py-16 text-center text-muted-foreground">Memuat check-in…</p></Island>, { page: 'checkin', data: {} })
