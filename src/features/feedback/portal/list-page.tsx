import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { POST_SORTS, STATUS_LABELS, parsePostQuery, type PostSort } from '../contract'
import { portalPage, portalProduct } from './Document'
import { portalPath } from './format'
import { PostRow, plainText } from './views'
import { NotFoundBody } from './not-found'

const SORT_LABELS: Record<PostSort, string> = { votes: 'Teratas', newest: 'Terbaru', trending: 'Sedang ramai' }

/** The portal's home (every public board) or one board (`boardSlug`): side list of boards, sort, search, posts. */
export async function listPage(c: Context<Env>, boardSlug: string | null) {
  const db = database(c.env)
  const product = await db.feedbackPublicProduct(c.req.param('slug') ?? '')
  if (!product) return c.notFound()
  const boards = await db.feedbackPublicBoards(product.id)
  const board = boardSlug === null ? null : boards.find(item => item.slug === boardSlug)
  const data = { product: portalProduct(product), boards: boards.map(({ id, name, accepts_posts }) => ({ id, name, accepts_posts })), page: 'list' as const, boardId: board?.id }
  if (board === undefined) return portalPage(c, product, { title: 'Papan tidak ditemukan', path: c.req.path, noindex: true, tab: 'masukan' }, <NotFoundBody slug={product.slug} />, data, 404)
  const params = c.req.query()
  const query = parsePostQuery({ ...params, board: board ? String(board.id) : undefined })
  if ('error' in query) return c.redirect(portalPath(product.slug, board ? `/papan/${board.slug}` : '/'))
  const page = (await db.feedbackPosts(product.id, query, { kind: 'public', tokenHash: null }))!
  const here = portalPath(product.slug, board ? `/papan/${board.slug}` : '/')
  const link = (change: Record<string, string | null>) => {
    const next = new URLSearchParams()
    for (const [key, value] of Object.entries({ sort: query.sort === 'votes' ? null : query.sort, status: query.status, q: query.search || null, ...change })) if (value) next.set(key, value)
    const search = next.toString()
    return search ? `${here}?${search}` : here
  }
  const boardName = new Map(boards.map(item => [item.id, item.name]))
  const total = boards.reduce((sum, item) => sum + item.post_count, 0)
  const filtered = Boolean(query.search || query.status || query.cursor)
  const body = <div class="grid grid-cols-1 gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
    <nav aria-label="Papan" class="flex gap-1 overflow-x-auto md:flex-col">
      {[{ slug: null, name: 'Semua masukan', post_count: total }, ...boards].map(item =>
        <a href={portalPath(product.slug, item.slug ? `/papan/${item.slug}` : '/')} aria-current={(board?.slug ?? null) === item.slug ? 'page' : undefined}
          class="flex shrink-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:font-semibold">
          <span>{item.name}</span><span class="text-muted-foreground">{item.post_count}</span>
        </a>)}
    </nav>
    <section class="min-w-0">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold">{board ? board.name : 'Bantu kami memilih yang dibangun berikutnya'}</h1>
          <p class="mt-1 text-muted-foreground">{board?.description || 'Dukung masukan yang kamu perlukan, atau kirim yang baru.'}</p>
        </div>
        <button type="button" data-new-post class="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90">Kirim masukan</button>
      </div>
      <form method="get" action={here} role="search" class="my-5 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Urutan" class="flex gap-1 rounded-lg bg-muted p-1">
          {POST_SORTS.map(sort => <a href={link({ sort: sort === 'votes' ? null : sort, cursor: null })} aria-current={query.sort === sort ? 'page' : undefined}
            class="rounded-md px-3 py-1.5 text-sm font-medium aria-[current=page]:bg-background aria-[current=page]:shadow-sm">{SORT_LABELS[sort]}</a>)}
        </div>
        {query.sort !== 'votes' && <input type="hidden" name="sort" value={query.sort} />}
        <label class="sr-only" for="fb-status">Status</label>
        <select id="fb-status" name="status" class="h-9 rounded-md border bg-background px-2 text-sm">
          <option value="">Semua status</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => <option value={value} selected={query.status === value}>{label}</option>)}
        </select>
        <label class="sr-only" for="fb-q">Cari masukan</label>
        <input id="fb-q" type="search" name="q" value={query.search} placeholder="Cari masukan" class="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm sm:max-w-72" />
        <button class="h-9 rounded-md border px-3 text-sm font-medium hover:bg-muted">Terapkan</button>
      </form>
      {page.posts.length
        ? page.posts.map(post => <PostRow slug={product.slug} post={post} boardName={board ? undefined : boardName.get(post.board_id)} excerpt={plainText(post.excerpt, 160)} />)
        : <p class="border-t py-8 text-muted-foreground">{query.search || query.status ? 'Belum ada masukan yang cocok.' : 'Belum ada masukan. Jadilah yang pertama.'}</p>}
      {page.next && <a href={link({ cursor: page.next })} class="mt-4 inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted">Muat lebih banyak</a>}
    </section>
  </div>
  return portalPage(c, product, { title: board?.name, description: board?.description, path: board ? `/papan/${board.slug}` : '/', tab: 'masukan', noindex: filtered }, body, data)
}
