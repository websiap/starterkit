import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { ACTION, LINK, PROSE, TAG } from '../../../../app/styles'
import { isFail, positiveId, postPath } from '../../../../contract'
import { renderMarkdown } from '../../../../markdown'
import { notFound, page } from '../../../../site/Document'
import { Ago, Author, Control, Icon, OUTLINE } from '../../../../site/parts'
import { sessionOf } from '../../../../site/session'

export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c), id = positiveId(c.req.param('id'))
  const data = session && id ? await database(c.env).urunjawabHistory(session.user.id, id) : null
  if (!data || isFail(data)) return notFound(c, session, 'Riwayat tidak ditemukan')
  const { revisions, kind, question, mine, moderate } = data
  const here = `/t/${data.post_id}/riwayat`
  return page(c, session, { title: `Riwayat suntingan: ${question.title}`, noindex: true }, <div class="mx-auto max-w-3xl space-y-6">
    <div class="space-y-2"><a class={`text-sm ${LINK}`} href={postPath({ id: data.post_id, kind, question })}>Kembali ke {kind === 'question' ? 'pertanyaan' : 'jawaban'}</a><h1 class="text-2xl font-semibold tracking-tight">Riwayat suntingan</h1></div>
    {mine && !moderate && <div class="space-y-3 rounded-lg bg-muted px-4 py-3 text-sm">
      <p><b>Ada data pribadi di versi lama?</b> Kamu tidak bisa menghapusnya sendiri, karena riwayat juga dipakai untuk memeriksa penyalahgunaan. Minta moderator menghapusnya: pilih alasan Lainnya, lalu tulis versi mana yang harus dihapus. Jangan tulis ulang datanya.</p>
      <Control signedIn next={here} class={`${OUTLINE} h-8 px-3`} data={{ 'data-report-post': data.post_id }}><Icon name="flag" />Minta ke moderator</Control>
    </div>}
    {moderate && <p class="rounded-lg bg-muted px-4 py-3 text-sm">Versi lama yang memuat data pribadi bisa dihapus permanen. Kalau datanya masih ada di versi sekarang, sunting tulisannya dulu.</p>}
    {revisions.map((version, n) => <section class="space-y-3 border-t pt-5">
      <p class="text-sm text-muted-foreground"><b class="font-medium text-foreground">{n === 0 ? 'Versi sekarang' : n === revisions.length - 1 ? 'Versi pertama' : `Versi ${revisions.length - n}`}</b>, {n === revisions.length - 1 ? 'ditulis' : 'disunting'} oleh <Author person={version.editor} />, <Ago at={version.created_at} /></p>
      {version.removed && <p class="text-sm text-muted-foreground italic">Isi versi ini dihapus permanen oleh {version.removed.by ? <Author person={version.removed.by} /> : 'moderator'}, <Ago at={version.removed.at} />.</p>}
      {version.title && <><h2 class="font-semibold break-words">{version.title}</h2><div class="flex flex-wrap gap-1.5">{version.tags.map(tag => <span class={TAG}>{tag}</span>)}</div></>}
      {!version.removed && <div class={PROSE} dangerouslySetInnerHTML={{ __html: renderMarkdown(version.body) }} />}
      {moderate && version.id !== null && !version.removed && <Control signedIn next={here} class={`${ACTION} -ml-2`} data={{ 'data-remove-version': version.id }}><Icon name="trash" />Hapus versi ini</Control>}
    </section>)}
  </div>)
}
