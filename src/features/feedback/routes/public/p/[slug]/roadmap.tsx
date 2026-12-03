import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { STATUS_LABELS } from '@/features/feedback/contract'
import { portalPage, portalProduct } from '@/features/feedback/portal/Document'
import { portalPath } from '@/features/feedback/portal/format'

/** Three columns: Direncanakan, Dikerjakan, and Selesai in the last 90 days. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const product = await db.feedbackPublicProduct(c.req.param('slug') ?? '')
  if (!product) return c.notFound()
  const [boards, roadmap] = await Promise.all([db.feedbackPublicBoards(product.id), db.feedbackRoadmap(product.id, null)])
  const body = <>
    <h1 class="text-2xl font-bold">Roadmap</h1>
    <p class="mt-1 text-muted-foreground">Yang direncanakan, sedang dikerjakan, dan baru selesai.</p>
    <div class="mt-6 grid gap-4 md:grid-cols-3">
      {(['planned', 'progress', 'done'] as const).map(status => <section aria-labelledby={`fb-road-${status}`} class="rounded-2xl bg-muted p-4">
        <h2 id={`fb-road-${status}`} class="font-semibold">{STATUS_LABELS[status]} <span class="font-normal text-muted-foreground">{roadmap![status].length}</span></h2>
        {roadmap![status].length
          ? roadmap![status].map(post => <a href={portalPath(product.slug, `/masukan/${post.slug}`)} class="mt-2.5 block rounded-xl border bg-background px-3.5 py-3 hover:border-primary">
            <span class="font-medium">{post.title}</span>
            <span class="mt-1 block text-sm text-muted-foreground">{post.vote_count} suara</span>
          </a>)
          : <p class="mt-2.5 text-sm text-muted-foreground">Kosong.</p>}
      </section>)}
    </div>
  </>
  const data = { product: portalProduct(product), boards: boards.map(({ id, name, accepts_posts }) => ({ id, name, accepts_posts })), page: 'roadmap' as const }
  return portalPage(c, product, { title: 'Roadmap', path: '/roadmap', tab: 'roadmap' }, body, data)
}
