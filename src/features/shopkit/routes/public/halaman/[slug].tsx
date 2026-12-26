import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { plainText, renderPage } from '@/features/shopkit/markdown'
import { pageImages } from '@/features/shopkit/page'
import { storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { PUBLIC_STORE_CACHE_CONTROL } from '@/features/shopkit/cache'
import { database } from '@/server/db'

/** One of the store's own pages (Halaman Tambahan). A page only reachable by its link stays out of search engines. */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug') ?? ''
  const page = await database(c.env).shopkitStorePage(slug)
  if (!page) return storeNotFound(c, `/halaman/${slug}`, 'Halaman tidak ditemukan', 'Halaman ini tidak ada atau sudah tidak ditampilkan.')
  return storePage(c, { title: page.title, description: plainText(page.body), path: `/halaman/${page.slug}`, tags: true, noindex: page.visibility === 'link', image: pageImages(page.body)[0], cacheControl: PUBLIC_STORE_CACHE_CONTROL },
    <article class="mx-auto max-w-2xl space-y-5">
      <h1 class="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{page.title}</h1>
      <div class="prose-store [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: renderPage(page.body) }} />
    </article>)
}
