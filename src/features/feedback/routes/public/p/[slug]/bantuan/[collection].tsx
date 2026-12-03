import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { portalPage } from '@/features/feedback/portal/Document'
import { portalPath } from '@/features/feedback/portal/format'
import { ArticleLink, HelpSearch } from '@/features/feedback/portal/help'
import { loadPortal } from '@/features/feedback/portal/load'

/** One public collection with its published articles in order. */
export const GET: Handler<Env> = async (c) => {
  const portal = await loadPortal(c)
  if (!portal) return c.notFound()
  const { product } = portal
  const collection = (await database(c.env).feedbackPublicHelp(product.id))?.find(item => item.slug === c.req.param('collection'))
  if (!collection) {
    const body = <div class="py-10">
      <h1 class="text-2xl font-bold">Koleksi tidak ditemukan</h1>
      <p class="mt-2 text-muted-foreground">Koleksi ini tidak ada, atau belum berisi artikel.</p>
      <a href={portalPath(product.slug, '/bantuan')} class="mt-4 inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted">Ke pusat bantuan</a>
    </div>
    return portalPage(c, product, { title: 'Koleksi tidak ditemukan', path: c.req.path, tab: 'bantuan', noindex: true }, body, portal.data('help'), 404)
  }
  const body = <div class="max-w-3xl">
    <a href={portalPath(product.slug, '/bantuan')} class="text-sm text-muted-foreground hover:underline">← Pusat bantuan</a>
    <h1 class="mt-3 text-2xl font-bold">{collection.name}</h1>
    {collection.description && <p class="mt-1 text-muted-foreground">{collection.description}</p>}
    <div class="mt-6 space-y-2.5">{collection.articles.map(article => <ArticleLink slug={product.slug} article={article} />)}</div>
    <div class="mt-10"><HelpSearch slug={product.slug} q="" /></div>
  </div>
  return portalPage(c, product, { title: collection.name, description: collection.description, path: `/bantuan/${collection.slug}`, tab: 'bantuan' }, body, portal.data('help'))
}
