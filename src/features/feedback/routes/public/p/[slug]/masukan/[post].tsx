import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { portalPage, portalProduct } from '@/features/feedback/portal/Document'
import { ago, portalPath } from '@/features/feedback/portal/format'
import { NotFoundBody } from '@/features/feedback/portal/not-found'
import { Markdown, StatusBadge, VoteButton, plainText } from '@/features/feedback/portal/views'

/** One post with its votes and comments. A merged post redirects (301) to the post it was merged into. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const product = await db.feedbackPublicProduct(c.req.param('slug') ?? '')
  if (!product) return c.notFound()
  const boards = await db.feedbackPublicBoards(product.id)
  const post = await db.feedbackPost(product.id, { slug: c.req.param('post') ?? '' }, { kind: 'public', tokenHash: null })
  const data = { product: portalProduct(product), boards: boards.map(({ id, name, accepts_posts }) => ({ id, name, accepts_posts })), page: 'post' as const }
  if (!post) return portalPage(c, product, { title: 'Masukan tidak ditemukan', path: c.req.path, noindex: true, tab: 'masukan' }, <NotFoundBody slug={product.slug} />, data, 404)
  if (post.merged_into_post) return c.redirect(portalPath(product.slug, `/masukan/${post.merged_into_post.slug}`), 301)
  const top = post.comments.filter(comment => comment.parent_id === null)
  const body = <div class="max-w-3xl">
    <a href={portalPath(product.slug, `/papan/${post.board.slug}`)} class="text-sm text-muted-foreground hover:underline">← {post.board.name}</a>
    <article class="mt-4 flex gap-5">
      <VoteButton post={post} large />
      <div class="min-w-0 flex-1">
        <h1 class="text-2xl font-bold">{post.title}</h1>
        <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <StatusBadge status={post.status} />
          <span class="min-w-0">oleh {post.author?.name ?? 'Tamu'}{post.author?.kind === 'staff' && <span class="ml-1.5 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Tim</span>}</span>
          <span>{ago(post.created_at)}</span>
        </div>
        {post.body && <div class="mt-4"><Markdown source={post.body} /></div>}
        {post.merged.length > 0 && <p class="mt-4 text-sm text-muted-foreground">Digabung dari: {post.merged.map(item => item.title).join(', ')}</p>}
        <div id="fb-post-actions" />
      </div>
    </article>
    <section id="fb-comments" aria-labelledby="fb-comments-title" class="mt-10">
      <h2 id="fb-comments-title" class="text-lg font-semibold">Komentar ({post.comment_count})</h2>
      {top.length
        ? top.map(comment => <div class="border-t py-4">
          <p class="text-sm"><b>{comment.author.name}</b>{comment.author.kind === 'staff' && <span class="ml-1.5 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Tim</span>} <span class="text-muted-foreground">{ago(comment.created_at)}</span></p>
          <p class="mt-1 whitespace-pre-line">{comment.deleted ? 'Komentar dihapus.' : comment.body}</p>
          {post.comments.filter(reply => reply.parent_id === comment.id).map(reply => <div class="ml-6 mt-3 border-l pl-4">
            <p class="text-sm"><b>{reply.author.name}</b>{reply.author.kind === 'staff' && <span class="ml-1.5 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Tim</span>} <span class="text-muted-foreground">{ago(reply.created_at)}</span></p>
            <p class="mt-1 whitespace-pre-line">{reply.deleted ? 'Komentar dihapus.' : reply.body}</p>
          </div>)}
        </div>)
        : <p class="mt-3 text-muted-foreground">Belum ada komentar.</p>}
    </section>
  </div>
  return portalPage(c, product, { title: post.title, description: plainText(post.body, 200) || undefined, path: `/masukan/${post.slug}`, tab: 'masukan' }, body, { ...data, post })
}
