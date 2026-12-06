import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { idParam, STATE_LABELS } from '@/features/blog/contract'
import { StaticPage } from '@/features/blog/public/views'
import { setPageHead } from '@/project/page-head'

/** `/pratinjau/halaman/:id`: a static page in any status, for admins only. Same rules as `/pratinjau/:id`. */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  setPageHead(c, { noindex: true })
  const id = idParam(c.req.param('id'))
  const db = database(c.env)
  const { user } = await db.authStatus(sessionToken(c))
  if (id === null || !user || user.role !== 'admin' || user.must_change_password) return c.notFound()
  const [page, state] = await Promise.all([db.blogPreviewPage(id), db.blogGetPage(id).then((found) => found?.state)])
  if (!page || !state) return c.notFound()
  setPageHead(c, { title: `Pratinjau: ${page.title}`, noindex: true })
  return c.render(<StaticPage page={page}
    banner={<p class="preview-banner" role="status">Pratinjau · {STATE_LABELS[state]} · hanya terlihat oleh admin. <a href={`/admin/pages/${id}/edit`}>Kembali ke editor</a></p>} />)
}
