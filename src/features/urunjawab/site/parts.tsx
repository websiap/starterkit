// Pieces of the public pages (server JSX).
import type { Child } from 'hono/jsx'
import { ACTION, TAG } from '../app/styles'
import { LEVELS, questionPath, type Person, type QuestionSummary, type TagRef } from '../contract'
import { ago, initials, nf, timeOf } from '../format'
import { ICONS } from './icons'

export const BUTTON = 'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&_svg]:size-4'
export const PRIMARY = `${BUTTON} bg-primary text-primary-foreground hover:bg-primary/90`
export const OUTLINE = `${BUTTON} border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground`

export const Icon = ({ name, class: className }: { name: keyof typeof ICONS; class?: string }) => <svg class={className} viewBox="0 0 24 24" width="16" height="16" fill="none"
  stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g dangerouslySetInnerHTML={{ __html: ICONS[name] }} /></svg>

export const Ago = ({ at }: { at: string }) => <time datetime={at} title={timeOf(at)}>{ago(at)}</time>

export function Avatar({ person, size = 'size-7' }: { person: { name: string; avatar: string } | null; size?: string }) {
  const box = `${size} shrink-0 rounded-full bg-secondary`
  return person?.avatar
    ? <img src={person.avatar} alt="" loading="lazy" referrerpolicy="no-referrer" class={`${box} object-cover`} />
    : <span aria-hidden="true" class={`${box} flex items-center justify-center text-[0.65rem] font-semibold text-secondary-foreground`}>{person ? initials(person.name) : '?'}</span>
}
/** A name that links to the public profile, with the points while reputation is on. */
export const Author = ({ person }: { person: Person | null }) => person
  ? <><a class="font-medium text-foreground hover:underline" href={`/u/${person.handle}`}>{person.name}</a>{person.points !== null && <> <span title="Poin reputasi" class="tabular-nums">{nf(person.points)}</span></>}</>
  : <span class="italic">Pengguna dihapus</span>

export const Tags = ({ tags }: { tags: TagRef[] }) => <>{tags.map(tag => <a class={`${TAG} hover:bg-accent`} href={`/tag/${tag.slug}`}>{tag.name}</a>)}</>
export const Badge = ({ kind, children }: { kind: 'outline' | 'success'; children: Child }) => <span class={`inline-flex w-fit shrink-0 items-center rounded-full border px-2 py-0.5 align-middle text-xs font-medium whitespace-nowrap ${kind === 'success' ? 'border-transparent bg-success/15 text-success' : ''}`}>{children}</span>
export const levelName = (level: number) => `tingkat ${level} (${LEVELS[level - 1]})`

/** One question in a list: votes and answers first, since they tell whether opening it is worth the time. */
export function QuestionRow({ item }: { item: QuestionSummary }) {
  const answers = item.accepted ? 'border-transparent bg-primary text-primary-foreground' : item.answer_count ? 'border-primary/40 text-primary' : 'border-dashed'
  return <li class="flex gap-4 py-4 sm:gap-5">
    <div class="flex w-14 shrink-0 flex-col items-stretch gap-1.5 text-center text-xs text-muted-foreground sm:w-16">
      <span class="py-0.5"><b class="block text-base leading-tight font-semibold text-foreground tabular-nums">{nf(item.vote_count)}</b>suara</span>
      <span class={`rounded-md border py-1 ${answers}`} title={item.accepted ? 'Sudah ada jawaban yang diterima' : undefined}><b class="block text-base leading-tight font-semibold tabular-nums">{nf(item.answer_count)}</b>jawaban</span>
    </div>
    <div class="min-w-0 flex-1 space-y-1.5">
      <h2 class="text-base leading-snug font-semibold break-words"><a class="hover:text-primary hover:underline" href={questionPath(item)}>{item.title}</a>{item.closed && <> <Badge kind="outline">Ditutup</Badge></>}</h2>
      <p class="line-clamp-2 text-sm break-words text-muted-foreground">{item.excerpt}</p>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 pt-0.5 text-xs text-muted-foreground">
        <span class="flex flex-wrap gap-1.5"><Tags tags={item.tags} /></span>
        <span class="sm:ml-auto"><Author person={item.author} /> · <Ago at={item.created_at} /></span>
      </div>
    </div>
  </li>
}

/**
 * A control that needs an account: a button the client entry answers (`data-*`), or for a visitor, whose page runs no
 * script, a link to login that comes back here.
 */
export function Control({ signedIn, next, class: className = ACTION, label, pressed, data = {}, children }: {
  signedIn: boolean; next: string; class?: string; label?: string; pressed?: boolean; data?: Record<string, string | number>; children: Child
}) {
  if (!signedIn) return <a class={className} href={loginPath(next)} rel="nofollow" aria-label={label} title={label}>{children}</a>
  return <button type="button" class={className} aria-label={label} title={label} aria-pressed={pressed === undefined ? undefined : pressed ? 'true' : 'false'} {...data}>{children}</button>
}
export const loginPath = (next: string) => `/login?next=${encodeURIComponent(next)}`
