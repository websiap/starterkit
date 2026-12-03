import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { plainText } from '@/features/feedback/markdown'
import { portalPage } from '@/features/feedback/portal/Document'
import { longDate, portalPath } from '@/features/feedback/portal/format'
import { Markdown } from '@/features/feedback/portal/views'
import { loadPortal } from '@/features/feedback/portal/load'

/** One published article with "Apakah ini membantu?" (the client entry sends the answer) and the others of its collection. */
export const GET: Handler<Env> = async (c) => {
  const portal = await loadPortal(c)
  if (!portal) return c.notFound()
  const { product } = portal
  const db = database(c.env)
  const article = await db.feedbackArticle(product.id, { slug: c.req.param('article') ?? '' }, 'public', null)
  if (!article) {
    const body = <div class="py-10">
      <h1 class="text-2xl font-bold">Artikel tidak ditemukan</h1>
      <p class="mt-2 text-muted-foreground">Artikel ini tidak ada, atau sudah ditarik.</p>
      <a href={portalPath(product.slug, '/bantuan')} class="mt-4 inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted">Ke pusat bantuan</a>
    </div>
    return portalPage(c, product, { title: 'Artikel tidak ditemukan', path: c.req.path, tab: 'bantuan', noindex: true }, body, portal.data('help'), 404)
  }
  const others = (await db.feedbackPublicHelp(product.id))?.find(item => item.id === article.collection_id)?.articles.filter(item => item.id !== article.id) ?? []
  const answer = (value: 'yes' | 'no', label: string, count: number) =>
    <button type="button" data-helpful={value} aria-pressed="false"
      class="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
      {label} <span data-helpful-count={value} class="tabular-nums">{count}</span>
    </button>
  const body = <div class="grid gap-10 lg:grid-cols-[minmax(0,1fr)_260px]">
    <article class="min-w-0 max-w-3xl">
      <a href={portalPath(product.slug, `/bantuan/${article.collection.slug}`)} class="text-sm text-muted-foreground hover:underline">← {article.collection.name}</a>
      <h1 class="mt-3 text-3xl font-bold">{article.title}</h1>
      <p class="mt-2 text-sm text-muted-foreground">Diperbarui {longDate(article.updated_at)}</p>
      <div class="mt-6"><Markdown source={article.body} /></div>
      <div id="fb-helpful" role="group" aria-labelledby="fb-helpful-label" class="mt-10 flex flex-wrap items-center gap-3 rounded-xl border p-4">
        <b id="fb-helpful-label">Apakah ini membantu?</b>
        {answer('yes', 'Ya', article.helpful_yes)}
        {answer('no', 'Tidak', article.helpful_no)}
        <span data-helpful-note role="status" class="text-sm text-muted-foreground" />
      </div>
    </article>
    {others.length > 0 && <aside aria-labelledby="fb-others" class="lg:pt-10">
      <h2 id="fb-others" class="text-sm font-semibold">Artikel lain di {article.collection.name}</h2>
      <ul class="mt-3 space-y-2 text-sm">{others.slice(0, 8).map(item => <li><a href={portalPath(product.slug, `/bantuan/artikel/${item.slug}`)} class="hover:text-primary hover:underline">{item.title}</a></li>)}</ul>
    </aside>}
  </div>
  const meta = { title: article.title, description: article.summary || plainText(article.body), path: `/bantuan/artikel/${article.slug}`, tab: 'bantuan' as const }
  return portalPage(c, product, meta, body, portal.data('article', { articleId: article.id }))
}
