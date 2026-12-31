import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Poin Loyalitas customer page (`/akun/poin`). 404 while points are off; redirects to Masuk when signed out. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  if (!await db.shopkitPointsEnabled()) {
    c.header('Cache-Control', 'private, no-store')
    return storeNotFound(c, '/akun/poin', 'Halaman tidak ditemukan', 'Alamat ini tidak ada di toko.')
  }
  const hash = await customerHash(c)
  const rawPage = Number(c.req.query('page') ?? '1')
  const rawReqPage = Number(c.req.query('rpage') ?? '1')
  const points = hash
    ? await db.shopkitStoreRewards(hash, {
      page: Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1,
      reqPage: Number.isInteger(rawReqPage) && rawReqPage >= 1 ? rawReqPage : 1,
    })
    : null
  if (!points) {
    c.header('Cache-Control', 'private, no-store')
    return c.redirect(`/akun/masuk?next=${encodeURIComponent('/akun/poin')}`)
  }
  return storePage(c, { title: 'Poin Loyalitas', path: '/akun/poin', noindex: true, cacheControl: 'private, no-store' }, <div class="mx-auto max-w-3xl space-y-5">
    <div class="space-y-1">
      <a href="/akun" class="text-sm text-muted-foreground hover:text-foreground">‹ Akun</a>
      <h1 class="text-2xl font-semibold tracking-tight">Poin Loyalitas</h1>
    </div>
    <Island page="points"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { points } })
}
