import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import { Island, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Akun Saya: orders, profile and saved addresses, password. Without a customer session it sends to Masuk. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env), hash = await customerHash(c)
  const account = await db.shopkitAccount(hash)
  if (!account) return c.redirect('/akun/masuk')
  const po = await db.shopkitMyPo(hash)
  return storePage(c, { title: 'Akun Saya', path: '/akun', noindex: true }, <div class="space-y-5">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold tracking-tight">Halo, {account.firstName}</h1>
      <p class="text-sm text-muted-foreground">{account.email}</p>
    </div>
    {'items' in po && (po.reseller || po.items.length > 0) && <a href="/akun/po" class="flex items-center justify-between gap-3 rounded-xl border bg-card p-5 hover:border-primary">
      <span><span class="block font-semibold">PO Saya</span><span class="text-sm text-muted-foreground">Isi jumlah pre-order dan lihat komitmenmu.</span></span>
      <span aria-hidden="true" class="text-xl text-muted-foreground">›</span>
    </a>}
    <Island page="account"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { account } })
}
