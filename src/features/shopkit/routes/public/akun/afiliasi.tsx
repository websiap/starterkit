import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import { renderPage } from '@/features/shopkit/markdown'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Halaman Afiliasi pelanggan (`/akun/afiliasi`), 16k compact form (state, code, terms, payout/bank). */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const db = database(c.env)
  const hash = await customerHash(c)
  const origin = new URL(c.req.url).origin
  const view = await db.shopkitStoreAffiliateView(hash, origin)
  if (!view) {
    const enabled = await db.shopkitAffiliateEnabled()
    if (!enabled) return storeNotFound(c, '/akun/afiliasi', 'Halaman tidak ditemukan', 'Program afiliasi sedang tidak aktif.')
    const account = await db.shopkitAccount(hash)
    if (!account) return c.redirect('/akun/masuk?next=%2Fakun%2Fafiliasi')
    return c.redirect('/daftar-afiliasi')
  }
  const latestHtml = view.latestTerms ? renderPage(view.latestTerms.body) : ''
  const agreedHtml = view.agreedTerms ? renderPage(view.agreedTerms.body) : ''
  return storePage(c, { title: 'Afiliasi', path: '/akun/afiliasi', noindex: true, cacheControl: 'private, no-store' }, <div class="mx-auto max-w-xl space-y-5">
    <div class="space-y-1">
      <a href="/akun" class="text-sm text-muted-foreground hover:text-foreground">‹ Akun</a>
      <h1 class="text-2xl font-semibold tracking-tight">Afiliasi</h1>
    </div>
    <Island page="affiliate"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { affiliate: view, affiliateTermsHtml: latestHtml, affiliateAgreedHtml: agreedHtml } })
}
