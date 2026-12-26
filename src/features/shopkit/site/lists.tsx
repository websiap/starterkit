import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PUBLIC_STORE_CACHE_CONTROL } from '../cache'
import type { StoreSort } from '../storefront'
import { storeNotFound, storePage } from './Document'
import { Chips, Empty, Pager, ProductGrid } from './parts'

const SORTS: { value: StoreSort; label: string }[] = [{ value: 'terbaru', label: 'Terbaru' }, { value: 'termurah', label: 'Harga Terendah' }, { value: 'termahal', label: 'Harga Tertinggi' }]
const sortOf = (value: string | undefined): StoreSort => SORTS.find((s) => s.value === value)?.value ?? 'terbaru'
const pageOf = (value: string | undefined) => Math.max(1, Math.min(10_000, Number.parseInt(value ?? '1', 10) || 1))

/** `/produk` and `/kategori/:slug`: category chips, search, sort, pages. */
export async function productList(c: Context<Env>, categorySlug?: string) {
  const q = (c.req.query('q') ?? '').slice(0, 100).trim()
  const sort = sortOf(c.req.query('urut'))
  const db = database(c.env)
  const [result, home] = await Promise.all([db.shopkitStoreList({ q, category: categorySlug, sort, page: pageOf(c.req.query('hal')) }), db.shopkitStoreHome()])
  const base = categorySlug ? `/kategori/${categorySlug}` : '/produk'
  if (!result) return storeNotFound(c, base, 'Kategori tidak ditemukan', 'Kategori ini tidak ada atau sudah dihapus.')
  const href = (patch: { urut?: StoreSort; hal?: number }) => {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    const s = patch.urut ?? sort
    if (s !== 'terbaru') params.set('urut', s)
    if (patch.hal && patch.hal > 1) params.set('hal', String(patch.hal))
    const text = params.toString()
    return text ? `${base}?${text}` : base
  }
  const title = result.category?.name ?? (q ? `Hasil pencarian “${q}”` : 'Semua Produk')
  return storePage(c, { title, path: base, tags: true, noindex: !!q || result.page > 1, cacheControl: PUBLIC_STORE_CACHE_CONTROL }, <div class="space-y-5">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold tracking-tight">{title}</h1>
      <p class="text-sm text-muted-foreground">{result.total} produk</p>
    </div>
    {home.categories.length > 0 && <Chips items={[{ label: 'Semua', href: '/produk', active: !categorySlug }, ...home.categories.map((cat) => ({ label: cat.name, href: `/kategori/${cat.slug}`, active: cat.slug === categorySlug }))]} />}
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <span class="text-muted-foreground">Urutkan:</span>
      {SORTS.map((s) => <a href={href({ urut: s.value })} aria-current={s.value === sort ? 'true' : undefined}
        class={`rounded-md px-2.5 py-1 ${s.value === sort ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{s.label}</a>)}
      {q && <a href={categorySlug ? base : '/produk'} class="ml-auto text-muted-foreground underline hover:text-foreground">Hapus pencarian</a>}
    </div>
    {result.items.length ? <ProductGrid items={result.items} /> : <Empty title="Produk tidak ditemukan" text={q ? 'Coba kata kunci lain.' : 'Belum ada produk di sini.'} />}
    <Pager page={result.page} pages={result.pages} href={(hal) => href({ hal })} />
  </div>)
}

export async function catalogPage(c: Context<Env>, slug: string) {
  const result = await database(c.env).shopkitStoreCatalog(slug, pageOf(c.req.query('hal')))
  if (!result) return storeNotFound(c, `/katalog/${slug}`, 'Katalog tidak ditemukan', 'Katalog ini tidak ada atau sudah dihapus.')
  return storePage(c, { title: result.name, path: `/katalog/${slug}`, tags: true, noindex: result.page > 1, cacheControl: PUBLIC_STORE_CACHE_CONTROL }, <div class="space-y-5">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold tracking-tight">{result.name}</h1>
      <p class="text-sm text-muted-foreground">{result.total} produk</p>
    </div>
    {result.items.length ? <ProductGrid items={result.items} /> : <Empty title="Katalog masih kosong" text="Belum ada produk di katalog ini." />}
    <Pager page={result.page} pages={result.pages} href={(hal) => (hal > 1 ? `/katalog/${slug}?hal=${hal}` : `/katalog/${slug}`)} />
  </div>)
}
