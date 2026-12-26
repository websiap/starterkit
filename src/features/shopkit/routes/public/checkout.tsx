import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { Island, storePage } from '@/features/shopkit/site/Document'

/** Checkout. The cart lives in the browser, so the page is the island (site/CheckoutPage.tsx). */
export const GET: Handler<Env> = (c) => storePage(c, { title: 'Checkout', path: '/checkout', tags: 'apart', noindex: true }, <div class="space-y-5">
  <h1 class="text-2xl font-semibold tracking-tight">Checkout</h1>
  <Island page="checkout"><p class="py-16 text-center text-muted-foreground">Memuat checkout…</p></Island>
  <noscript><p class="text-center text-sm">Aktifkan JavaScript untuk checkout.</p></noscript>
</div>, { data: { turnstile: String(c.get('publicSettings')?.['shopkit.turnstileSiteKey'] ?? '') } })
