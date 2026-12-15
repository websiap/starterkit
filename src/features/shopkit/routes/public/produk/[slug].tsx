import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { customerHash } from '@/features/shopkit/http'
import { priceRange } from '@/features/shopkit/format'
import { plainText, renderMarkdown } from '@/features/shopkit/markdown'
import { selection } from '@/features/shopkit/picker'
import { Island, mediaUrl, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { PUBLIC_STORE_CACHE_CONTROL } from '@/features/shopkit/cache'

/** The product page: gallery, name, price, description on the server; the buy box is the React island. */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const hash = await customerHash(c)
  const page = await database(c.env).shopkitStoreProduct(slug, hash)
  if (!page) return storeNotFound(c, `/produk/${slug}`, 'Produk tidak ditemukan', 'Produk ini tidak ada atau tidak lagi dijual.')
  const { product, category } = page
  const range = selection(product, product.groups.map(() => null), 1)
  const [main, ...rest] = product.images
  return storePage(c, {
    title: page.seo.title, description: page.seo.description || plainText(page.description), path: `/produk/${product.slug}`, noindex: page.seo.noindex, image: main,
    cacheControl: hash ? 'private, no-store' : PUBLIC_STORE_CACHE_CONTROL,
  }, <div class="space-y-8 pb-24 md:pb-0">
    <nav aria-label="Breadcrumb" class="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
      <a href="/" class="hover:text-foreground">Beranda</a><span>/</span>
      {category ? <a href={`/kategori/${category.slug}`} class="hover:text-foreground">{category.name}</a> : <a href="/produk" class="hover:text-foreground">Produk</a>}
    </nav>
    <div class="grid gap-6 md:grid-cols-2 md:gap-10">
      <div class="space-y-3">
        <div class="aspect-square overflow-hidden rounded-2xl border bg-muted">
          {main ? <img data-main-image src={mediaUrl(main)} alt={product.name} class="size-full object-cover" /> : <div class="grid size-full place-items-center text-sm text-muted-foreground">Belum ada gambar</div>}
        </div>
        {rest.length > 0 && <div class="flex gap-2 overflow-x-auto pb-1">
          {product.images.map((key, i) => <button type="button" data-thumb={mediaUrl(key)} aria-label={`Gambar ${i + 1}`} aria-pressed={i === 0 ? 'true' : 'false'}
            class="size-16 shrink-0 overflow-hidden rounded-lg border-2 border-transparent aria-pressed:border-primary sm:size-20"><img src={mediaUrl(key)} alt="" loading="lazy" class="size-full object-cover" /></button>)}
        </div>}
      </div>
      <div class="space-y-5">
        <h1 class="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{product.name}</h1>
        <Island page="product">
          <p class="text-2xl font-semibold">{priceRange(range.min, range.max)}</p>
        </Island>
      </div>
    </div>
    {page.description.trim() && <section class="max-w-3xl space-y-3 border-t pt-6">
      <h2 class="text-lg font-semibold">Deskripsi</h2>
      <div class="prose-store text-[15px]" dangerouslySetInnerHTML={{ __html: renderMarkdown(page.description) }} />
    </section>}
    {page.spec && page.spec.rows.length > 0 && <section class="max-w-3xl space-y-3 border-t pt-6">
      <h2 class="text-lg font-semibold">Spesifikasi</h2>
      <dl class="divide-y overflow-hidden rounded-lg border text-[15px]">{page.spec.rows.map((row) => <div class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-4 py-2.5 odd:bg-muted/40">
        <dt class="text-muted-foreground">{row.label}</dt><dd class="whitespace-pre-line">{row.value}</dd></div>)}</dl>
    </section>}
  </div>, { data: { product } })
}
