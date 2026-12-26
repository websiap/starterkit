import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { customerHash } from '@/features/shopkit/http'
import { minimumTotal, priceRange, rupiah } from '@/features/shopkit/format'
import { plainText, renderMarkdown } from '@/features/shopkit/markdown'
import { offerOf } from '@/features/shopkit/feed'
import { selection, startChoice } from '@/features/shopkit/picker'
import { Island, mediaUrl, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { PUBLIC_STORE_CACHE_CONTROL } from '@/features/shopkit/cache'
import { productJsonLd } from '@/features/shopkit/json-ld'
import { Rating, ReviewItems } from '@/features/shopkit/site/reviews'

/** The product page: gallery, name, price, description on the server; the buy box is the React island. */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const hash = await customerHash(c)
  const page = await database(c.env).shopkitStoreProduct(slug, hash)
  if (!page) return storeNotFound(c, `/produk/${slug}`, 'Produk tidak ditemukan', 'Produk ini tidak ada atau tidak lagi dijual.')
  const { product, category } = page
  const range = selection(product, product.groups.map(() => null), 1)
  // A combination in the address (the product feed's links) has its price in this HTML: Google compares the two.
  const chosen = startChoice(product.groups, c.req.query('v'))
  const picked = selection(product, chosen, product.minQty), offer = picked.combo && offerOf(product, picked.combo)
  const [main, ...rest] = product.images
  return storePage(c, {
    title: page.seo.title, description: page.seo.description || plainText(page.description), path: `/produk/${product.slug}`, tags: true, noindex: page.seo.noindex, image: main,
    cacheControl: hash ? 'private, no-store' : PUBLIC_STORE_CACHE_CONTROL,
    jsonLd: productJsonLd(c.req.url, { name: product.name, slug: product.slug, images: product.images, min: range.min, max: range.max, offer, rating: page.reviews?.total ?? null }),
  }, <div class="space-y-8">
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
        <div class="space-y-2">
          <h1 class="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{product.name}</h1>
          {page.reviews && <a href="#ulasan" class="inline-block text-sm hover:underline"><Rating total={page.reviews.total} /></a>}
        </div>
        <Island page="product">
          <p class="flex flex-wrap items-baseline gap-x-3"><span class="text-2xl font-semibold">{picked.price !== undefined ? rupiah(picked.price) : priceRange(range.min, range.max)}</span>
            {picked.price !== undefined && picked.compareAt != null && picked.compareAt > picked.price && <span class="text-muted-foreground line-through">{rupiah(picked.compareAt)}</span>}</p>
          {picked.price !== undefined && product.minQty > 1 && <p class="text-sm text-muted-foreground">{minimumTotal(product.minQty, picked.price)}</p>}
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
    {page.reviews && <section id="ulasan" class="max-w-3xl scroll-mt-28 md:scroll-mt-20 space-y-3 border-t pt-6">
      <div class="flex flex-wrap items-baseline justify-between gap-2"><h2 class="text-lg font-semibold">Ulasan</h2><Rating total={page.reviews.total} class="text-sm" /></div>
      <ReviewItems page={page.reviews.latest} />
      {page.reviews.latest.next !== null && <a href={`/produk/${product.slug}/ulasan`} class="inline-block rounded-md border px-4 py-2 text-sm hover:bg-muted">Lihat semua {page.reviews.total.count} ulasan</a>}
    </section>}
  </div>, { data: { product, chosen } })
}
