import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { customerHash } from '@/features/shopkit/http'
import { Island, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Akun Saya: orders, profile and saved addresses, password. Without a customer session it sends to Masuk. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env), hash = await customerHash(c)
  const account = await db.shopkitAccount(hash)
  if (!account) return c.redirect('/akun/masuk')
  const [po, points, balance, affiliate] = await Promise.all([
    db.shopkitMyPo(hash), db.shopkitPointsSummary(hash), db.shopkitBalanceSummary(hash), db.shopkitStoreAffiliateView(hash),
  ])
  const useAction = points?.use === 'balance'
    ? (points.balanceEnabled ? 'siap diubah jadi saldo' : 'terkumpul')
    : points?.use === 'both'
      ? (points.balanceEnabled ? 'siap ditukar hadiah atau saldo' : 'siap ditukar hadiah')
      : 'siap ditukar hadiah'
  const pointsLine = points === null
    ? null
    : points.balance < 0
      ? `Poinmu −${formatNumber(Math.abs(points.balance))}: ${formatNumber(Math.abs(points.balance))} poin berikutnya menutup poin dari pesanan yang direfund.`
      : !points.canEarn
        ? points.usable > 0
          ? `${formatNumber(points.usable)} poin ${useAction}. Akunmu saat ini tidak mengumpulkan poin baru.`
          : 'Akunmu tidak mengumpulkan poin.'
        : `${formatNumber(points.usable)} poin ${useAction}.`
  return storePage(c, { title: 'Akun Saya', path: '/akun', noindex: true, cacheControl: 'private, no-store' }, <div class="space-y-5">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold tracking-tight">Halo, {account.firstName}</h1>
      <p class="text-sm text-muted-foreground">{account.email}</p>
    </div>
    {points !== null && <a href="/akun/poin" class="flex items-center justify-between gap-3 rounded-xl border bg-card p-5 hover:border-primary">
      <span><span class="block font-semibold">Poin Loyalitas</span><span class="text-sm text-muted-foreground">{pointsLine}</span></span>
      <span aria-hidden="true" class="text-xl text-muted-foreground">›</span>
    </a>}
    {balance !== null && <a href="/akun/saldo" class="flex items-center justify-between gap-3 rounded-xl border bg-card p-5 hover:border-primary">
      <span><span class="block font-semibold">Saldo</span><span class="text-sm text-muted-foreground">{rupiah(balance.amount)}</span></span>
      <span aria-hidden="true" class="text-xl text-muted-foreground">›</span>
    </a>}
    {affiliate !== null && (affiliate.programEnabled || affiliate.code) && <a href="/akun/afiliasi" class="flex items-center justify-between gap-3 rounded-xl border bg-card p-5 hover:border-primary">
      <span><span class="block font-semibold">Afiliasi</span><span class="text-sm text-muted-foreground">Kode: {affiliate.code}</span></span>
      <span aria-hidden="true" class="text-xl text-muted-foreground">›</span>
    </a>}
    {'items' in po && (po.reseller || po.items.length > 0) && <a href="/akun/po" class="flex items-center justify-between gap-3 rounded-xl border bg-card p-5 hover:border-primary">
      <span><span class="block font-semibold">PO Saya</span><span class="text-sm text-muted-foreground">Isi jumlah pre-order dan lihat komitmenmu.</span></span>
      <span aria-hidden="true" class="text-xl text-muted-foreground">›</span>
    </a>}
    <Island page="account"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { account } })
}
