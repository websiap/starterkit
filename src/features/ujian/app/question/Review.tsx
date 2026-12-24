/** @jsxImportSource react */
// A question with its key and somebody's answer: a participant's released result, the teacher's look at one, and the key alone.
import { useContext, type ReactNode } from 'react'
import { BookOpen, Check, Circle, CircleDashed, Clock, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/ui/utils'
import type { Review, ReviewItem } from '../../contract'
import { same } from '../../grade'
import { LETTERS } from './QuestionView'
import { FileUrl, RichText } from './RichText'

export const number = (value: number) => value.toLocaleString('id-ID', { maximumFractionDigits: 2 })
/** Whose answer it is, in the words of the page; `key` shows no answer at all. */
type Mode = 'mine' | 'theirs' | 'key'

function statusOf({ answer, got, points }: ReviewItem): { label: string; icon: LucideIcon; tone: string } {
  if (answer === null) return { label: 'Tidak dijawab', icon: CircleDashed, tone: 'text-muted-foreground' }
  if (got === null) return { label: 'Menunggu koreksi', icon: Clock, tone: 'text-warning' }
  return got >= points ? { label: 'Benar', icon: Check, tone: 'text-success' } : got > 0 ? { label: 'Sebagian benar', icon: Circle, tone: 'text-warning' } : { label: 'Salah', icon: X, tone: 'text-destructive' }
}

export function ReviewList({ review: { items, passages }, mode }: { review: Review; mode: Mode }) {
  return <ol className="space-y-4">{items.map((item, i) => {
    const passage = item.passage_id !== null && items[i - 1]?.passage_id !== item.passage_id ? passages.find(other => other.id === item.passage_id) : undefined
    return <li key={item.id} className="space-y-4">{passage && <details className="rounded-xl border bg-card"><summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 font-medium"><BookOpen className="size-4 shrink-0" />Bacaan</summary><div className="border-t px-4 py-3 leading-relaxed"><RichText text={passage.body} /></div></details>}<ReviewCard item={item} n={i + 1} mode={mode} /></li>
  })}</ol>
}

export function ReviewCard({ item, n, mode }: { item: ReviewItem; n: number; mode: Mode }) {
  const url = useContext(FileUrl), status = statusOf(item)
  return <article className="space-y-4 rounded-xl border bg-card p-4">
    <header className="flex items-center justify-between gap-3 text-sm"><h3 className="font-medium">Soal {n}</h3>{mode === 'key' ? <span className="text-muted-foreground">{number(item.points)} poin</span>
      : <span className="flex items-center gap-3"><span className={cn('flex items-center gap-1 font-medium', status.tone)}><status.icon className="size-4" />{status.label}</span><span className="text-muted-foreground tabular-nums">{item.got === null ? '–' : number(item.got)} / {number(item.points)}</span></span>}</header>
    {item.audio_id && <audio controls preload="none" src={url(item.audio_id)} className="w-full" />}
    <QuestionText text={item.body} />
    {body(item, mode)}
    {item.explanation && <Explanation text={item.explanation} />}
  </article>
}

/** Only the text, the key, and the explanation: inside a list that has its own heading. */
export const QuestionKey = ({ item }: { item: ReviewItem }) => <div className="space-y-3"><QuestionText text={item.body} />{body(item, 'key')}{item.explanation && <Explanation text={item.explanation} />}</div>
const QuestionText = ({ text }: { text: string }) => <div className="leading-relaxed"><RichText text={text} blank={at => <b className="mx-0.5 rounded bg-muted px-1.5 py-0.5 text-sm">({at})</b>} /></div>
const Explanation = ({ text }: { text: string }) => <section className="space-y-1 rounded-lg bg-muted p-3 text-sm"><h4 className="font-medium">Pembahasan</h4><RichText text={text} /></section>

const at = (answer: ReviewItem['answer'], key: number): unknown => answer && typeof answer === 'object' ? (answer as Record<number, unknown>)[key] : undefined
const Nothing = () => <span className="text-muted-foreground">Kosong</span>
function body(item: ReviewItem, mode: Mode): ReactNode {
  const { answer } = item, whose = mode === 'mine' ? 'Jawabanmu' : 'Jawaban'
  const text = (value: unknown) => typeof value === 'string' && value ? <span className="break-words">{value}</span> : <Nothing />, rich = (value: string | undefined) => value === undefined ? <Nothing /> : <RichText text={value} />
  const table = (rows: { name: ReactNode; given: ReactNode; key: ReactNode; right: boolean }[], named = true) => <Rows rows={rows} named={named} whose={mode === 'key' ? null : whose} />
  switch (item.type) {
    case 'single': case 'multiple': return <ul className="space-y-2">{item.content.options.map((option, i) => {
      const chosen = Array.isArray(answer) ? answer.includes(i) : answer === i, right = option.ok === true
      return <li key={i} className={cn('flex items-start gap-3 rounded-lg border p-3', right ? 'border-success bg-success/8' : chosen && 'border-destructive bg-destructive/8')}><b className="w-4 shrink-0 text-sm leading-6">{LETTERS[i]}</b><div className="min-w-0 flex-1"><RichText text={option.t} />
        {(right || chosen) && <p className={cn('mt-1 text-xs font-medium', right ? 'text-success' : 'text-destructive')}>{[chosen && whose, right && 'Kunci'].filter(Boolean).join(' · ')}</p>}</div></li>
    })}</ul>
    case 'truefalse': { const word = (value: unknown) => value === true ? 'Benar' : value === false ? 'Salah' : <Nothing />; return table(item.content.rows.map((row, i) => ({ name: <RichText text={row.t} />, given: word(at(answer, i)), key: word(row.ok), right: at(answer, i) === row.ok }))) }
    case 'match': return table(item.content.pairs.map((pair, i) => ({ name: <RichText text={pair.l} />, given: rich(at(answer, i) as string | undefined), key: <RichText text={pair.r} />, right: at(answer, i) === pair.r })))
    case 'category': { const { groups, items } = item.content; return table(items.map((row, i) => ({ name: <RichText text={row.t} />, given: rich(groups[at(answer, i) as number]), key: rich(groups[row.g]), right: at(answer, i) === row.g }))) }
    case 'order': { const { items, right } = item.content, given = Array.isArray(answer) ? answer : []; return table(items.map((_, i) => { const mine = items[given[i] ?? -1], key = items[right?.[i] ?? i]; return { name: <b>{i + 1}</b>, given: rich(mine), key: rich(key), right: mine === key } })) }
    case 'blank': return table(item.content.blanks.map((answers, i) => { const typed = at(answer, i + 1); return { name: <b>({i + 1})</b>, given: text(typed), key: text(answers.join(' / ')), right: typeof typed === 'string' && answers.some(other => same(other, typed)) } }))
    case 'short': return table([{ name: null, given: text(answer), key: text(item.content.answers.join(' / ')), right: item.got === item.points }], false)
    case 'essay': return <div className="space-y-3">{mode !== 'key' && <div className="rounded-lg border p-3 whitespace-pre-wrap break-words">{text(answer)}</div>}
      {item.content.rubric ? <section className="space-y-1 rounded-lg border border-success bg-success/8 p-3 text-sm"><h4 className="font-medium">Contoh jawaban atau rubrik</h4><p className="whitespace-pre-wrap break-words">{item.content.rubric}</p></section> : mode === 'key' && <p className="text-sm text-muted-foreground">Dinilai oleh pengoreksi. Belum ada rubrik.</p>}</div>
  }
}
function Rows({ rows, named, whose }: { rows: { name: ReactNode; given: ReactNode; key: ReactNode; right: boolean }[]; named: boolean; whose: string | null }) {
  return <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>{named && <th className="p-2 font-medium"><span className="sr-only">Bagian</span></th>}{whose && <th className="p-2 font-medium">{whose}</th>}<th className="p-2 font-medium">Kunci</th></tr></thead>
    <tbody className="divide-y">{rows.map((row, i) => <tr key={i} className="align-top">{named && <td className="p-2">{row.name}</td>}{whose && <td className="p-2"><span className="flex items-start gap-1.5">{row.right ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Benar" /> : <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Salah" />}<span className="min-w-0">{row.given}</span></span></td>}<td className="p-2">{row.key}</td></tr>)}</tbody></table></div>
}
