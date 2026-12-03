import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { HELP_LIMITS } from '@/features/feedback/contract'
import { portalPage } from '@/features/feedback/portal/Document'
import { portalPath } from '@/features/feedback/portal/format'
import { ArticleLink, HelpSearch } from '@/features/feedback/portal/help'
import { loadPortal } from '@/features/feedback/portal/load'

/** The help center: public collections with their articles, or search results for `?q=`. */
export const GET: Handler<Env> = async (c) => {
  const portal = await loadPortal(c)
  if (!portal) return c.notFound()
  const { product } = portal
  const db = database(c.env)
  const q = (c.req.query('q') ?? '').trim().slice(0, HELP_LIMITS.query)
  const intro = <>
    <h1 class="text-2xl font-bold">Pusat bantuan</h1>
    <p class="mt-1 text-muted-foreground">Panduan memakai {product.name}. Tidak menemukan jawabannya? Kirim masukan atau tanya lewat aplikasi.</p>
    <HelpSearch slug={product.slug} q={q} />
  </>
  if (q) {
    const hits = await db.feedbackSearchHelp(product.id, q, 'public')
    const body = <>{intro}
      <section aria-label="Hasil pencarian" class="mt-6 max-w-3xl space-y-2.5">
        <p class="text-sm text-muted-foreground" role="status">{hits.length ? `${hits.length} artikel cocok dengan “${q}”.` : `Tidak ada artikel yang cocok dengan “${q}”. Coba kata lain.`}</p>
        {hits.map(hit => <ArticleLink slug={product.slug} article={{ slug: hit.slug, title: hit.title, summary: '' }} note={`${hit.collection} · ${hit.excerpt}`} />)}
      </section>
    </>
    return portalPage(c, product, { title: `Cari: ${q}`, path: '/bantuan', tab: 'bantuan', noindex: true }, body, portal.data('help'))
  }
  const collections = (await db.feedbackPublicHelp(product.id)) ?? []
  const body = <>{intro}
    {collections.length
      ? <div class="mt-8 grid gap-4 md:grid-cols-2">
        {collections.map(collection => <section aria-labelledby={`fb-col-${collection.id}`} class="rounded-2xl bg-muted p-5">
          <h2 id={`fb-col-${collection.id}`} class="text-lg font-semibold"><a href={portalPath(product.slug, `/bantuan/${collection.slug}`)} class="hover:underline">{collection.name}</a></h2>
          {collection.description && <p class="mt-1 text-sm text-muted-foreground">{collection.description}</p>}
          <ul class="mt-3 space-y-1.5">
            {collection.articles.slice(0, 5).map(article => <li><a href={portalPath(product.slug, `/bantuan/artikel/${article.slug}`)} class="hover:text-primary hover:underline">{article.title}</a></li>)}
          </ul>
          {collection.articles.length > 5 && <a href={portalPath(product.slug, `/bantuan/${collection.slug}`)} class="mt-3 inline-block text-sm font-medium text-primary hover:underline">Lihat semua {collection.articles.length} artikel</a>}
        </section>)}
      </div>
      : <p class="mt-8 text-muted-foreground">Belum ada artikel bantuan.</p>}
  </>
  return portalPage(c, product, { title: 'Pusat bantuan', description: `Panduan dan jawaban seputar ${product.name}.`, path: '/bantuan', tab: 'bantuan' }, body, portal.data('help'))
}
