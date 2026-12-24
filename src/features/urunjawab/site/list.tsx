// The question lists: `/`, `/tag/<slug>`, and `/cari` (docs/urunjawab/SPEC.md, section 4).
import type { Child } from 'hono/jsx'
import { EMPTY, LINK, TAG } from '../app/styles'
import { SORTS, type QuestionList, type Sort, type Tag } from '../contract'
import { nf } from '../format'
import { OUTLINE, QuestionRow } from './parts'

export const sortOf = (value: string | undefined): Sort => value && Object.hasOwn(SORTS, value) ? value as Sort : 'terbaru'

export function ListBody({ title, intro, path, sort, list, first, popular, empty, moreLink }: {
  title: string; intro: string; path: string; sort: Sort | null; list: QuestionList; first: boolean; popular: Tag[]; empty: Child; moreLink: string | null
}) {
  const sortLink = (id: string) => id === 'terbaru' ? path : `${path}?urut=${id}`
  return <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_220px]">
    <section class="min-w-0">
      <div class="space-y-1"><h1 class="text-2xl font-semibold tracking-tight text-balance break-words">{title}</h1><p class="text-sm text-muted-foreground">{intro}</p></div>
      {sort && <nav aria-label="Urutan" class="mt-5 flex gap-5 overflow-x-auto border-b text-sm">{Object.entries(SORTS).map(([id, label]) =>
        <a href={sortLink(id)} aria-current={sort === id ? 'page' : undefined} class="-mb-px border-b-2 border-transparent pb-2 whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground">{label}</a>)}</nav>}
      {list.items.length ? <ul class={`divide-y ${sort ? '' : 'mt-4 border-t'}`}>{list.items.map(item => <QuestionRow item={item} />)}</ul> : <div class={`${EMPTY} mt-6 space-y-4`}>{empty}</div>}
      {(moreLink || !first) && <nav aria-label="Halaman" class="flex flex-wrap gap-2 border-t pt-5">
        {!first && <a class={OUTLINE} href={sort ? sortLink(sort) : path}>Ke halaman pertama</a>}
        {moreLink && <a class={`${OUTLINE} ml-auto`} rel="next" href={moreLink}>Berikutnya</a>}
      </nav>}
    </section>
    {popular.length > 0 && <aside class="space-y-3"><h2 class="text-sm font-semibold">Tag populer</h2>
      <ul class="flex flex-wrap gap-2 lg:flex-col lg:gap-1">{popular.map(tag => <li class="flex items-center gap-2 text-xs text-muted-foreground lg:justify-between"><a class={`${TAG} hover:bg-accent`} href={`/tag/${tag.slug}`}>{tag.name}</a>{nf(tag.question_count)}</li>)}</ul>
      <a class={`text-sm ${LINK}`} href="/tag">Semua tag</a></aside>}
  </div>
}
/** The most used tags beside a list. `tags` comes sorted by use. */
export const popularOf = (tags: Tag[]) => tags.filter(tag => tag.question_count > 0).slice(0, 8)
