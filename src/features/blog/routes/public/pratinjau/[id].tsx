import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { idParam, STATE_LABELS } from '@/features/blog/contract'
import { PostPage } from '@/features/blog/public/views'
import { setPageHead } from '@/project/page-head'

/**
 * `/pratinjau/:id`: a post in any status with the public layout, for admins only (SPEC §2). Never cached, never
 * indexed. Anyone else gets the 404 page, so the address does not say whether the post exists.
 */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  setPageHead(c, { noindex: true })
  const id = idParam(c.req.param('id'))
  const db = database(c.env)
  const { user } = await db.authStatus(sessionToken(c))
  if (id === null || !user || user.role !== 'admin' || user.must_change_password) return c.notFound()
  const [post, state] = await Promise.all([db.blogPreviewPost(id), db.blogGetPost(id).then((found) => found?.state)])
  if (!post || !state) return c.notFound()
  setPageHead(c, { title: `Pratinjau: ${post.title}`, noindex: true })
  return c.render(<PostPage post={post} settings={c.get('publicSettings')} preview
    banner={<p class="preview-banner" role="status">Pratinjau · {STATE_LABELS[state]} · hanya terlihat oleh admin. <a href={`/admin/posts/${id}/edit`}>Kembali ke editor</a></p>} />)
}
