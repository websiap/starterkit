import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { dateLabel } from '@/features/shopkit/format'
import { customerHash } from '@/features/shopkit/http'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Checkout from a PO List. Without anything to pay now, back to the list, which says why. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? '', back = `/akun/po/${encodeURIComponent(code)}`, path = `${back}/bayar`
  const list = await database(c.env).shopkitMyPoList(await customerHash(c), code)
  if ('error' in list) return list.status === 401 ? c.redirect(`/akun/masuk?next=${encodeURIComponent(path)}`) : storeNotFound(c, path, 'PO tidak ditemukan', 'PO ini tidak ada, atau tidak dibuka untuk grupmu.')
  if (!list.canPay || list.entries.every((e) => e.cancelled !== null || e.ordered >= e.qty)) return c.redirect(back)
  return storePage(c, { title: `Bayar ${list.name}`, path, noindex: true }, <div class="space-y-5">
    <div class="space-y-1"><a href={back} class="text-sm text-muted-foreground hover:text-foreground">‹ {list.name}</a>
      <h1 class="text-2xl font-semibold tracking-tight">Checkout dari List Komitmen</h1>
      <p class="text-sm text-muted-foreground">Bayar paling lambat {dateLabel(list.payUntil!)}.</p></div>
    <Island page="po-pay"><p class="py-16 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { po: list, turnstile: String(c.get('publicSettings')?.['shopkit.turnstileSiteKey'] ?? '') } })
}
