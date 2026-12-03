import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { portalPage } from '@/features/feedback/portal/Document'
import { ChangelogItem } from '@/features/feedback/portal/help'
import { loadPortal } from '@/features/feedback/portal/load'

/** Published changelog entries, newest first, with the posts each one shipped. */
export const GET: Handler<Env> = async (c) => {
  const portal = await loadPortal(c)
  if (!portal) return c.notFound()
  const { product } = portal
  const entries = (await database(c.env).feedbackChangelog(product.id, 'public')) ?? []
  const body = <div class="max-w-3xl">
    <h1 class="text-2xl font-bold">Catatan rilis</h1>
    <p class="mt-1 text-muted-foreground">Yang baru dan yang diperbaiki di {product.name}.</p>
    <div class="mt-4">
      {entries.length ? entries.map(entry => <ChangelogItem slug={product.slug} entry={entry} link />) : <p class="py-6 text-muted-foreground">Belum ada catatan rilis.</p>}
    </div>
  </div>
  return portalPage(c, product, { title: 'Catatan rilis', description: `Yang baru dan yang diperbaiki di ${product.name}.`, path: '/rilis', tab: 'rilis' }, body, portal.data('changelog'))
}
