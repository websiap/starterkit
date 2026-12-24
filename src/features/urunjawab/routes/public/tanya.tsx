import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isFail, positiveId } from '../../contract'
import { notFound, page } from '../../site/Document'
import { loginPath } from '../../site/parts'
import { sessionOf } from '../../site/session'

/** `/tanya` asks; `/tanya?sunting=<id>` edits a question or an answer. The form is the client entry's. */
export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c), { pathname, search } = new URL(c.req.url)
  if (!session) return c.redirect(loginPath(pathname + search))
  const db = database(c.env), userId = session.user.id
  const form = <div id="uj-form" class="mx-auto max-w-3xl"><p class="text-sm text-muted-foreground" role="status">Memuat…</p></div>
  if (c.req.query('sunting') !== undefined) {
    const id = positiveId(c.req.query('sunting'))
    const post = id && await db.urunjawabEditable(userId, id)
    if (!post || isFail(post)) return notFound(c, session, 'Tulisan tidak ditemukan')
    return page(c, session, { title: post.kind === 'question' ? 'Sunting pertanyaan' : 'Sunting jawaban', noindex: true }, form, { page: 'edit', id: post.id, createTag: (await db.urunjawabRights(userId))?.createTag ?? false })
  }
  const [rights, turnstile] = await Promise.all([db.urunjawabRights(userId), db.urunjawabTurnstile(userId)])
  return page(c, session, { title: 'Ajukan pertanyaan', noindex: true }, form, {
    page: 'ask', title: (c.req.query('judul') ?? '').slice(0, 150), approved: rights?.approved ?? false, createTag: rights?.createTag ?? false, turnstile: turnstile?.siteKey ?? '',
  })
}
