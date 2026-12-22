import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { dateLabel, poTime, priceRange } from '@/features/shopkit/format'
import { mediaUrl, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** A PO List period shown to every visitor while its list is open: products, normal prices, and how to join. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code') ?? '', path = `/po/${encodeURIComponent(code)}`
  const po = await database(c.env).shopkitStorePo(code)
  if (!po) return storeNotFound(c, path, 'PO tidak ditemukan', 'PO ini sudah ditutup atau tidak ada.')
  const signup = c.get('publicSettings')?.['shopkit.resellerSignup'] === true
  // Never kept past the closing time.
  const seconds = Math.max(0, Math.min(60, Math.floor((po.closesAt! - Date.now()) / 1000)))
  const steps = [signup ? 'Daftar jadi reseller.' : 'Hubungi toko untuk menjadi reseller.', 'Tunggu persetujuan toko lewat email.', 'Isi jumlah sebelum pengisian ditutup. Jumlah ini komitmen beli: bisa ditambah, tidak bisa dikurangi sendiri.', 'Bayar pada masa bayar, menjelang barang siap.']
  return storePage(c, { title: po.name, path, description: `PO khusus reseller, dibuka sampai ${poTime(po.closesAt!, po.timeZone)}.`, image: po.products[0]?.image, cacheControl: `public, max-age=${seconds}` },
    <div class="mx-auto max-w-2xl space-y-6">
      <div class="space-y-2">
        <span class="inline-block rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">PO khusus reseller</span>
        <h1 class="text-2xl font-semibold tracking-tight">{po.name}</h1>
        <p class="text-muted-foreground">Pengisian dibuka sampai {poTime(po.closesAt!, po.timeZone)}.{po.readyOn && ` Perkiraan siap ${dateLabel(po.readyOn)}.`}</p>
      </div>
      <section class="rounded-xl border bg-card">
        <ul class="divide-y">{po.products.map((p) => <li class="flex items-center gap-3 p-3">
          <span class="size-14 shrink-0 overflow-hidden rounded-md bg-muted">{p.image && <img src={mediaUrl(p.image)} alt="" loading="lazy" class="size-full object-cover" />}</span>
          <span class="min-w-0 flex-1 font-medium">{p.slug ? <a href={`/produk/${p.slug}`} class="hover:text-primary">{p.name}</a> : p.name}</span>
          <span class="shrink-0 text-sm tabular-nums">{priceRange(p.priceMin, p.priceMax)}</span>
        </li>)}</ul>
        <p class="border-t p-3 text-sm text-muted-foreground">Harga normal. Reseller mendapat harga khusus.</p>
      </section>
      <section class="space-y-2 rounded-xl border bg-card p-5"><h2 class="font-semibold">Cara ikut</h2>
        <ol class="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">{steps.map((s) => <li>{s}</li>)}</ol></section>
      <div class="flex flex-col gap-2 sm:flex-row">
        {signup && <a href="/daftar-reseller" class="flex-1 rounded-md bg-primary px-4 py-3 text-center font-medium text-primary-foreground hover:bg-primary/90">Daftar jadi reseller</a>}
        <a href={`/akun/po/${po.code}`} class="flex-1 rounded-md border px-4 py-3 text-center font-medium hover:bg-muted">Sudah reseller? Isi komitmen</a>
      </div>
    </div>)
}
