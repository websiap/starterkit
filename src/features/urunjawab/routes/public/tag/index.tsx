import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { EMPTY, TAG } from '../../../app/styles'
import { nf } from '../../../format'
import { page } from '../../../site/Document'
import { forVisitors, sessionOf } from '../../../site/session'

export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c)
  const tags = (await forVisitors(session, 'tags', () => database(c.env).urunjawabTags())).filter(tag => tag.question_count > 0)
  return page(c, session, { title: 'Tag', description: 'Semua tag dengan jumlah pertanyaannya.', canonical: '/tag' }, <>
    <h1 class="text-2xl font-semibold tracking-tight">Tag</h1>
    {tags.length ? <ul class="mt-5 grid gap-x-8 sm:grid-cols-2">{tags.map(tag => <li class="space-y-1.5 border-b py-4">
      <div class="flex items-center justify-between gap-3"><a class={`${TAG} hover:bg-accent`} href={`/tag/${tag.slug}`}>{tag.name}</a><span class="text-xs text-muted-foreground">{nf(tag.question_count)} pertanyaan</span></div>
      <p class="text-sm break-words text-muted-foreground">{tag.description || 'Belum ada keterangan.'}</p>
    </li>)}</ul> : <p class={`${EMPTY} mt-6`}>Belum ada tag. Tag muncul bersama pertanyaan pertama.</p>}
  </>)
}
