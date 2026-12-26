import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** The cart. Its lines live in the browser, so the page is the island; the server prices it through `/api/shopkit/cart`. */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Keranjang', path: '/keranjang', tags: true, noindex: true }, <div class="space-y-5">
  <h1 class="text-2xl font-semibold tracking-tight">Keranjang</h1>
  <Island page="cart"><p class="py-16 text-center text-muted-foreground">Memuat keranjang…</p></Island>
  <noscript><p class="text-center text-sm">Aktifkan JavaScript untuk memakai keranjang.</p></noscript>
</div>, { data: {} })
