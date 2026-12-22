import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { dateLabel, poTime } from '@/features/shopkit/format'
import { customerHash } from '@/features/shopkit/http'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { PoTag } from '@/features/shopkit/site/parts'
import { database } from '@/server/db'

/** One period for the signed-in partner: filling in the list while it is open, then the locked list. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? '', path = `/akun/po/${encodeURIComponent(code)}`
  const list = await database(c.env).shopkitMyPoList(await customerHash(c), code)
  if ('error' in list) return list.status === 401 ? c.redirect(`/akun/masuk?next=${encodeURIComponent(path)}`) : storeNotFound(c, path, 'PO tidak ditemukan', 'PO ini tidak ada, atau tidak dibuka untuk grupmu.')
  const plan = [list.phase !== 'payment' && list.phase !== 'finished' && list.payFrom && list.payUntil && `Rencana masa bayar ${dateLabel(list.payFrom)} – ${dateLabel(list.payUntil)}.`, list.readyOn && `Perkiraan siap ${dateLabel(list.readyOn)}.`].filter(Boolean).join(' ')
  const now = { draft: '', scheduled: `Pengisian dibuka ${poTime(list.opensAt!, list.timeZone)}.`, open: `Isi sampai ${poTime(list.closesAt!, list.timeZone)}.`, closed: 'List Komitmen sudah dikunci dan sedang disiapkan toko.',
    payment: `Bayar paling lambat ${list.payUntil ? dateLabel(list.payUntil) : '-'}.`, finished: '', cancelled: `Dibatalkan toko: ${list.cancelReason}` }[list.phase]
  return storePage(c, { title: list.name, path, noindex: true }, <div class="mx-auto max-w-2xl space-y-5">
    <div class="space-y-2"><a href="/akun/po" class="text-sm text-muted-foreground hover:text-foreground">‹ PO Saya</a>
      <div><PoTag phase={list.phase} /></div>
      <h1 class="text-2xl font-semibold tracking-tight">{list.name}</h1>
      <p class="text-sm text-muted-foreground">{now} {list.phase !== 'cancelled' && plan}</p></div>
    <Island page="po"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
  </div>, { data: { po: list } })
}
