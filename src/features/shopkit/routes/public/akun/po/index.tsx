import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { dateLabel, formatNumber, poTime } from '@/features/shopkit/format'
import { customerHash } from '@/features/shopkit/http'
import type { PoMine } from '@/features/shopkit/po'
import { storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { PoTag } from '@/features/shopkit/site/parts'
import { database } from '@/server/db'

const when = (p: PoMine) => p.phase === 'scheduled' ? `Dibuka ${poTime(p.opensAt!, p.timeZone)}` : p.phase === 'open' ? `Isi sampai ${poTime(p.closesAt!, p.timeZone)}`
  : p.phase === 'closed' ? `Pembayaran direncanakan mulai ${dateLabel(p.payFrom!)}` : p.phase === 'payment' ? `Bayar paling lambat ${dateLabel(p.payUntil!)}` : ''

/** PO Saya: the periods this partner may fill in, and those where they have a list. */
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitMyPo(await customerHash(c))
  if ('error' in result) return result.status === 401 ? c.redirect(`/akun/masuk?next=${encodeURIComponent('/akun/po')}`) : storeNotFound(c, '/akun/po', 'Halaman tidak ditemukan', 'Alamat ini tidak ada di toko.')
  return storePage(c, { title: 'PO Saya', path: '/akun/po', noindex: true }, <div class="mx-auto max-w-2xl space-y-5">
    <div class="space-y-1"><a href="/akun" class="text-sm text-muted-foreground hover:text-foreground">‹ Akun</a>
      <h1 class="text-2xl font-semibold tracking-tight">PO Saya</h1></div>
    {result.items.length === 0 && <p class="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
      {result.reseller ? 'Belum ada PO untuk grupmu saat ini.' : 'PO khusus untuk reseller. Hubungi toko untuk bergabung.'}</p>}
    <ul class="space-y-3">{result.items.map((p) => <li><a href={`/akun/po/${p.code}`} class="block space-y-1 rounded-xl border bg-card p-5 hover:border-primary">
      <PoTag phase={p.phase} />
      <span class="block font-semibold">{p.name}</span>
      <span class="block text-sm text-muted-foreground">{[when(p), p.total > 0 && `komitmen ${formatNumber(p.total)} barang`].filter(Boolean).join(' · ')}</span>
    </a></li>)}</ul>
  </div>)
}
