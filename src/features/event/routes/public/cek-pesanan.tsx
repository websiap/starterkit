import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, publicPage } from '@/features/event/site/Document'

/** Find a lost order link by its code and the buyer's email or WhatsApp number. */
export const GET: Handler<Env> = (c) => publicPage(c, { title: 'Cek pesanan', path: '/cek-pesanan', description: 'Temukan lagi pesanan dan tiket Anda.' },
  <Island page="lookup"><p class="py-16 text-center text-muted-foreground">Memuat…</p></Island>, { page: 'lookup', data: {} })
