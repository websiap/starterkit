import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { PUBLIC_STORE_CACHE_CONTROL } from '@/features/shopkit/cache'
import { mediaUrl, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { Empty } from '@/features/shopkit/site/parts'
import { Rating, ReviewItems } from '@/features/shopkit/site/reviews'

/** Every shown review of a product, 20 per page; `?sebelum=<id>` is the page of older ones. */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? '', before = c.req.query('sebelum')
  const page = await database(c.env).shopkitStoreReviews(slug, before && /^[1-9]\d{0,14}$/.test(before) ? Number(before) : null)
  if (!page) return storeNotFound(c, `/produk/${slug}/ulasan`, 'Halaman tidak ditemukan', 'Produk ini tidak ada atau tidak lagi dijual.')
  const { product, total } = page, path = `/produk/${product.slug}`
  const link = 'rounded-md border px-4 py-2 text-sm hover:bg-muted'
  return storePage(c, { title: `Ulasan ${product.name}`, path: `${path}/ulasan`, tags: true, noindex: true, cacheControl: PUBLIC_STORE_CACHE_CONTROL }, <div class="mx-auto max-w-3xl space-y-5">
    <a href={path} class="flex items-center gap-3 hover:underline">
      <span class="size-14 shrink-0 overflow-hidden rounded-md border bg-muted">{product.image && <img src={mediaUrl(product.image)} alt="" class="size-full object-cover" />}</span>
      <span class="min-w-0 break-words font-medium">{product.name}</span>
    </a>
    <div class="flex flex-wrap items-baseline justify-between gap-2"><h1 class="text-2xl font-semibold tracking-tight">Ulasan</h1>{total && <Rating total={total} class="text-sm" />}</div>
    {page.items.length ? <ReviewItems page={page} /> : <Empty title="Belum ada ulasan" text="Ulasan dari pembeli tampil di sini." />}
    {(before || page.next !== null) && <nav aria-label="Halaman" class="flex flex-wrap gap-3">
      {before && <a class={link} href={`${path}/ulasan`}>Ulasan terbaru</a>}
      {page.next !== null && <a class={link} href={`${path}/ulasan?sebelum=${page.next}`} rel="next">Ulasan sebelumnya</a>}
    </nav>}
  </div>)
}
