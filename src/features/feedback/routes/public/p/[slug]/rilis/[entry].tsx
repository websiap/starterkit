import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { plainText } from '@/features/feedback/markdown'
import { portalPage } from '@/features/feedback/portal/Document'
import { portalPath } from '@/features/feedback/portal/format'
import { ChangelogItem } from '@/features/feedback/portal/help'
import { loadPortal } from '@/features/feedback/portal/load'

/** One published changelog entry. */
export const GET: Handler<Env> = async (c) => {
  const portal = await loadPortal(c)
  if (!portal) return c.notFound()
  const { product } = portal
  const entry = await database(c.env).feedbackChangelogEntry(product.id, { slug: c.req.param('entry') ?? '' }, 'public')
  if (!entry) {
    const body = <div class="py-10">
      <h1 class="text-2xl font-bold">Catatan rilis tidak ditemukan</h1>
      <a href={portalPath(product.slug, '/rilis')} class="mt-4 inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted">Ke catatan rilis</a>
    </div>
    return portalPage(c, product, { title: 'Catatan rilis tidak ditemukan', path: c.req.path, tab: 'rilis', noindex: true }, body, portal.data('changelog'), 404)
  }
  const body = <div class="max-w-3xl">
    <a href={portalPath(product.slug, '/rilis')} class="text-sm text-muted-foreground hover:underline">← Catatan rilis</a>
    <ChangelogItem slug={product.slug} entry={entry} link={false} heading="h1" />
  </div>
  return portalPage(c, product, { title: entry.title, description: plainText(entry.body) || entry.title, path: `/rilis/${entry.slug}`, tab: 'rilis' }, body, portal.data('changelog'))
}
