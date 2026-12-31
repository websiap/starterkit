import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Saldo Pelanggan customer page (`/akun/saldo`). 404 while off and customer has no balance; redirects to Masuk when signed out. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const hash = await customerHash(c)
  const rawPage = Number(c.req.query('page') ?? '1')
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  if (!hash) {
    if (!await db.shopkitBalanceEnabled()) {
      c.header('Cache-Control', 'private, no-store')
      return storeNotFound(c, '/akun/saldo', 'Halaman tidak ditemukan', 'Alamat ini tidak ada di toko.')
    }
    c.header('Cache-Control', 'private, no-store')
    return c.redirect(`/akun/masuk?next=${encodeURIComponent('/akun/saldo')}`)
  }
  const balance = await db.shopkitStoreBalance(hash, page)
  if (!balance) {
    c.header('Cache-Control', 'private, no-store')
    if (!await db.shopkitBalanceEnabled()) {
      return storeNotFound(c, '/akun/saldo', 'Halaman tidak ditemukan', 'Alamat ini tidak ada di toko.')
    }
    return c.redirect(`/akun/masuk?next=${encodeURIComponent('/akun/saldo')}`)
  }
  return storePage(c, { title: 'Saldo', path: '/akun/saldo', noindex: true, cacheControl: 'private, no-store' }, <div class="mx-auto max-w-3xl space-y-5">
    <div class="space-y-1">
      <a href="/akun" class="text-sm text-muted-foreground hover:text-foreground">‹ Akun</a>
      <h1 class="text-2xl font-semibold tracking-tight">Saldo</h1>
    </div>
    <Island page="balance"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { balance } })
}
