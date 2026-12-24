import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { postPath, type PostListItem } from '../../../contract'
import { dateOf, nf } from '../../../format'
import { notFound, page } from '../../../site/Document'
import { Ago, Avatar, Badge, OUTLINE, levelName } from '../../../site/parts'
import { forVisitors, sessionOf } from '../../../site/session'

const List = ({ title, items }: { title: string; items: PostListItem[] }) => <section><h2 class="border-b pb-2 font-semibold">{title}</h2>
  {items.length ? <ul class="divide-y">{items.map(item => <li class="flex items-baseline gap-3 py-3 text-sm">
    <span class="w-8 shrink-0 text-right font-semibold tabular-nums" title="Suara">{nf(item.vote_count)}</span>
    <a class="min-w-0 flex-1 break-words hover:text-primary hover:underline" href={postPath(item)}>{item.question.title}</a>
    {item.kind === 'answer' && item.accepted && <Badge kind="success">Diterima</Badge>}
    <span class="shrink-0 text-xs text-muted-foreground max-sm:hidden"><Ago at={item.created_at} /></span>
  </li>)}</ul> : <p class="py-4 text-sm text-muted-foreground">Belum ada.</p>}</section>

export const GET: Handler<Env> = async c => {
  const session = await sessionOf(c), handle = c.req.param('handle')!.slice(0, 80)
  const person = await forVisitors(session, `profile:${handle}`, () => database(c.env).urunjawabProfile(session?.user.id ?? null, handle))
  if (!person) return notFound(c, session, 'Pengguna tidak ditemukan')
  const posts = person.questions.length + person.answers.length
  return page(c, session, { title: person.name, description: person.bio || `Pertanyaan dan jawaban dari ${person.name}.`, canonical: `/u/${person.handle}`, noindex: posts === 0 }, <div class="mx-auto max-w-3xl space-y-8">
    <header class="flex flex-wrap items-start gap-4"><Avatar person={person} size="size-14" />
      <div class="min-w-0 flex-1 space-y-1"><h1 class="text-2xl font-semibold tracking-tight break-words">{person.name}</h1>
        <p class="text-sm text-muted-foreground">@{person.handle} · bergabung {dateOf(person.joined)}{person.moderator && ' · Moderator'}</p>
        {person.bio && <p class="pt-1 text-sm break-words whitespace-pre-line">{person.bio}</p>}</div>
      {person.points !== null && person.level !== null && <div class="text-right"><p class="text-2xl font-semibold tabular-nums">{nf(person.points)}</p><p class="text-sm text-muted-foreground">poin, {levelName(person.level)}</p></div>}
    </header>
    {person.approval && <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
      <span>{person.approval.approved ? 'Akun ini disetujui. Tulisannya langsung tayang.' : 'Akun ini belum disetujui. Tulisannya ditinjau dulu.'}</span>
      {person.approval.approved && <button type="button" class={`${OUTLINE} h-8 px-3`} data-withdraw={person.approval.user_id}>Cabut persetujuan</button>}</div>}
    <List title="Pertanyaan" items={person.questions} /><List title="Jawaban" items={person.answers} />
  </div>)
}
