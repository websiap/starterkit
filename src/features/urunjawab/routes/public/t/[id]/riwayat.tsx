import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { LINK, PROSE, TAG } from '../../../../app/styles'
import { isFail, positiveId, postPath } from '../../../../contract'
import { renderMarkdown } from '../../../../markdown'
import { notFound, page } from '../../../../site/Document'
import { Ago, Author } from '../../../../site/parts'
import { sessionOf } from '../../../../site/session'

export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c), id = positiveId(c.req.param('id'))
  const data = session && id ? await database(c.env).urunjawabHistory(session.user.id, id) : null
  if (!data || isFail(data)) return notFound(c, session, 'Riwayat tidak ditemukan')
  const { revisions, kind, question } = data
  return page(c, session, { title: `Riwayat suntingan: ${question.title}`, noindex: true }, <div class="mx-auto max-w-3xl space-y-6">
    <div class="space-y-2"><a class={`text-sm ${LINK}`} href={postPath({ id: data.post_id, kind, question })}>Kembali ke {kind === 'question' ? 'pertanyaan' : 'jawaban'}</a><h1 class="text-2xl font-semibold tracking-tight">Riwayat suntingan</h1></div>
    {revisions.map((version, n) => <section class="space-y-3 border-t pt-5">
      <p class="text-sm text-muted-foreground"><b class="font-medium text-foreground">{n === 0 ? 'Versi sekarang' : n === revisions.length - 1 ? 'Versi pertama' : `Versi ${revisions.length - n}`}</b>, {n === revisions.length - 1 ? 'ditulis' : 'disunting'} oleh <Author person={version.editor} />, <Ago at={version.created_at} /></p>
      {version.title && <><h2 class="font-semibold break-words">{version.title}</h2><div class="flex flex-wrap gap-1.5">{version.tags.map(tag => <span class={TAG}>{tag}</span>)}</div></>}
      <div class={PROSE} dangerouslySetInnerHTML={{ __html: renderMarkdown(version.body) }} />
    </section>)}
  </div>)
}
