import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { ABANDONED_TOKEN } from '@/features/shopkit/abandoned-cart'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** A Checkout Tertinggal's link (from its email or from staff): the island puts the cart and contact back, then opens Checkout. */
export const GET: Handler<Env> = async (c) => {
  const token = c.req.param('token') ?? ''
  const cart = ABANDONED_TOKEN.test(token) ? await database(c.env).shopkitAbandonedCart(token) : null
  if (!cart) return storeNotFound(c, '/checkout', 'Keranjang tidak ditemukan', 'Pesanan ini mungkin sudah dibuat, atau link-nya sudah kedaluwarsa. Silakan pilih produk lagi.')
  return storePage(c, { title: 'Checkout', path: '/checkout', noindex: true }, <div class="space-y-5">
    <Island page="recover"><p class="py-16 text-center text-muted-foreground">Menyiapkan keranjang…</p></Island>
    <noscript><p class="text-center text-sm">Aktifkan JavaScript untuk checkout.</p></noscript>
  </div>, { data: { recover: { token, ...cart } } })
}
