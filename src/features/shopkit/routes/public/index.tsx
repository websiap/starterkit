import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { poTime } from '@/features/shopkit/format'
import { siteTitle } from '@/features/site/title'
import { database } from '@/server/db'
import { storePage } from '@/features/shopkit/site/Document'
import { PUBLIC_STORE_CACHE_CONTROL } from '@/features/shopkit/cache'
import { BundleGrid, Chips, ProductGrid } from '@/features/shopkit/site/parts'

/** The storefront's home: catalogs, categories, newest products. Tampilan will make the sections configurable. */
export const GET: Handler<Env> = async (c) => {
  const store = siteTitle(c.get('publicSettings'))
  const home = await database(c.env).shopkitStoreHome()
  const section = (title: string, href: string, body: unknown) => <section class="space-y-4">
    <div class="flex items-end justify-between gap-3">
      <h2 class="text-xl font-semibold tracking-tight">{title}</h2>
      <a href={href} class="shrink-0 text-sm font-medium text-primary hover:underline">Lihat semua</a>
    </div>
    {body}
  </section>
  return storePage(c, { title: store, path: '/', tags: true, googleVerification: home.verification, cacheControl: PUBLIC_STORE_CACHE_CONTROL }, <div class="space-y-10">
    <section class="rounded-2xl bg-gradient-to-br from-primary/15 via-primary/5 to-transparent px-6 py-10 sm:px-10 sm:py-14">
      <h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">{store}</h1>
      <p class="mt-2 max-w-xl text-muted-foreground">Pilih produk, masukkan ke keranjang, dan bayar dengan transfer bank.</p>
      <a href="/produk" class="mt-6 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90">Belanja sekarang</a>
    </section>
    {home.po.map((p) => <a href={`/po/${p.code}`} class="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-5 hover:border-primary sm:px-8">
      <span class="min-w-0"><span class="block text-xs font-semibold text-primary">PO khusus reseller</span>
        <span class="block text-lg font-semibold">{p.name}</span>
        <span class="block text-sm text-muted-foreground">Pengisian dibuka sampai {poTime(p.closesAt!, p.timeZone)}</span></span>
      <span class="text-sm font-medium text-primary">Lihat PO ›</span>
    </a>)}
    {home.categories.length > 0 && <section class="space-y-3">
      <h2 class="text-xl font-semibold tracking-tight">Kategori</h2>
      <Chips items={home.categories.map((cat) => ({ label: cat.name, href: `/kategori/${cat.slug}`, active: false }))} />
    </section>}
    {home.catalogs.map((catalog) => section(catalog.name, `/katalog/${catalog.slug}`, <ProductGrid items={catalog.items} />))}
    {home.bundles.length > 0 && section('Paket', '/paket', <BundleGrid items={home.bundles} />)}
    {home.newest.length
      ? section('Produk Terbaru', '/produk', <ProductGrid items={home.newest} />)
      : <p class="py-10 text-center text-muted-foreground">Toko sedang disiapkan. Silakan kembali lagi nanti.</p>}
  </div>)
}
