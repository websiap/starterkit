import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** A Berdu checkout link (checkout-link.ts): the island puts its items in the cart and opens Checkout. */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Checkout', path: '/checkout/new', noindex: true }, <div class="space-y-5">
  <Island page="checkout-link"><p class="py-16 text-center text-muted-foreground">Menyiapkan keranjang…</p></Island>
  <noscript><p class="text-center text-sm">Aktifkan JavaScript untuk checkout.</p></noscript>
</div>, { data: {} })
