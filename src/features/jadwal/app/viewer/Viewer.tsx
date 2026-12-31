/** @jsxImportSource react */
// The published timetable for teachers, students, and parents (SPEC 12), on the public link and for members. Made for a
// phone: choose a class, teacher, or room once, and see today. A wide screen shows the whole week.
import { useEffect, useState } from 'react'
import { ChevronsUpDown, MapPin, Search } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { cn } from '@/ui/utils'
import { clock } from '../../bells'
import type { Card, Published } from '../../contract'
import { byId } from '../../data'
import { DAY_NAMES } from '../../rules'
import { HUES, when } from '../bits'

export type Choice = { kind: 'class' | 'teacher' | 'room'; id: number }
const KINDS = [['class', 'kelas', 'Kelas'], ['teacher', 'guru', 'Guru'], ['room', 'ruang', 'Ruang']] as const
const listOf = (data: Published, kind: Choice['kind']) => ({ class: data.classes, teacher: data.teachers, room: data.rooms })[kind]

/** The choice in an address (`?guru=12`), when the timetable has it. */
export function readChoice(data: Published, params: URLSearchParams): Choice | null {
  for (const [kind, name] of KINDS) { const id = Number(params.get(name)); if (id && byId<{ id: number }>(listOf(data, kind), id)) return { kind, id } }
  return null
}
export const choiceParams = (choice: Choice | null): Record<string, string> => (choice ? { [KINDS.find(([kind]) => kind === choice.kind)![1]]: String(choice.id) } : {})

export function Viewer({ data, choice, onChoose }: { data: Published; choice: Choice | null; onChoose: (choice: Choice | null) => void }) {
  return <div className="space-y-5">{choice ? <Week key={`${choice.kind} ${choice.id}`} data={data} choice={choice} onOther={() => onChoose(null)} /> : <Pick data={data} onChoose={onChoose} />}
    <p className="text-xs text-muted-foreground">{data.term} · terbit {when(data.publishedAt)}</p></div>
}

function Pick({ data, onChoose }: { data: Published; onChoose: (choice: Choice) => void }) {
  const [text, setText] = useState(''), wanted = text.trim().toLowerCase(), found = KINDS.map(([kind, , label]) => ({ kind, label, items: listOf(data, kind).filter(({ name }) => name.toLowerCase().includes(wanted)) })).filter(({ items }) => items.length)
  return <><div className="relative"><Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" aria-label="Cari kelas, guru, atau ruang" placeholder="Cari kelas, guru, atau ruang" autoComplete="off" className="h-11 pl-9 text-base" value={text} onChange={event => setText(event.target.value)} /></div>
    {found.map(({ kind, label, items }) => <section key={kind} aria-label={label} className="space-y-2"><h2 className="font-semibold">{label}</h2><ul className={cn('grid gap-2', kind === 'class' ? 'grid-cols-3 sm:grid-cols-6' : 'sm:grid-cols-2 lg:grid-cols-3')}>{items.map(({ id, name }) => <li key={id} className="min-w-0"><button type="button" className={cn('min-h-11 w-full rounded-lg border bg-card px-3 py-2 text-sm font-medium hover:bg-accent', kind === 'class' ? 'text-center' : 'text-left')} onClick={() => onChoose({ kind, id })}>{name}</button></li>)}</ul></section>)}
    {!found.length && <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada nama yang cocok dengan “{text.trim()}”.</p>}</>
}

/** Today (Senin is 1) and the minutes since midnight, by the clock of the device. */
const readNow = () => { const now = new Date(); return { day: now.getDay() || 7, minutes: now.getHours() * 60 + now.getMinutes() } }
function useNow() {
  const [now, setNow] = useState(readNow)
  useEffect(() => { const timer = setInterval(() => setNow(old => { const next = readNow(); return next.day === old.day && next.minutes === old.minutes ? old : next }), 10_000); return () => clearInterval(timer) }, [])
  return now
}

function Week({ data, choice: { kind, id }, onOther }: { data: Published; choice: Choice; onOther: () => void }) {
  const now = useNow(), own = data.cards.filter(card => (kind === 'class' ? card.classes : kind === 'teacher' ? card.teachers : card.rooms).includes(id)), days = data.days.filter(day => day === now.day || own.some(card => card.day === day) || kind === 'class')
  // Today, or on a day off the next day of school.
  const [day, setDay] = useState(() => Array.from({ length: 7 }, (_, i) => (now.day - 1 + i) % 7 + 1).find(day => days.includes(day)) ?? 1), item = byId<{ id: number; name: string }>(listOf(data, kind), id)!
  const bell = kind === 'class' ? byId(data.classes, id)!.bell : null
  return <><div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-sm text-muted-foreground">{KINDS.find(([key]) => key === kind)![2]}</p><h2 className="text-xl font-semibold tracking-tight break-words">{item.name}</h2></div><Button variant="outline" className="shrink-0" onClick={onOther}><ChevronsUpDown />Pilih lain</Button></div>
    <div role="group" aria-label="Hari" className="flex gap-1.5 md:hidden">{days.map(item => <button key={item} type="button" aria-pressed={item === day} aria-label={`${DAY_NAMES[item]}${item === now.day ? ', hari ini' : ''}`} onClick={() => setDay(item)}
      className="relative min-h-11 min-w-0 flex-1 rounded-lg border bg-card text-sm font-medium aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">{DAY_NAMES[item]!.slice(0, 3)}{item === now.day && <i aria-hidden className="absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current" />}</button>)}</div>
    <div className="grid items-start gap-3 md:auto-cols-fr md:grid-flow-col">{days.map(item => <Day key={item} data={data} kind={kind} day={item} today={item === now.day} minutes={now.minutes} hidden={item !== day} cards={own.filter(card => card.day === item)} bell={bell} />)}</div></>
}

function Day({ data, kind, day, today, minutes, hidden, cards, bell }: { data: Published; kind: Choice['kind']; day: number; today: boolean; minutes: number; hidden: boolean; cards: Card[]; bell: number | null }) {
  const from = cards[0]?.start ?? 0, to = Math.max(0, ...cards.map(({ end }) => end))
  const breaks = data.breaks.filter(item => item.bell === bell && item.day === day && item.start >= from && item.end <= to)
  const rows = [...cards.map(card => ({ start: card.start, card, pause: null })), ...breaks.map(pause => ({ start: pause.start, card: null, pause }))].sort((a, b) => a.start - b.start)
  return <section aria-label={DAY_NAMES[day]} className={cn('min-w-0 space-y-2', hidden && 'max-md:hidden')}><h3 className="text-sm font-semibold">{DAY_NAMES[day]}{today && <span className="ml-2 font-normal text-primary">Hari ini</span>}</h3>
    {rows.length ? <ol className="space-y-2">{rows.map(({ card, pause }, i) => (card ? <Lesson key={i} data={data} kind={kind} card={card} now={today && card.start <= minutes && minutes < card.end} />
      : <li key={i} className="flex justify-between gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs text-muted-foreground"><span className="truncate">{pause.label || 'Istirahat'}</span><span className="tabular-nums">{clock(pause.start)}</span></li>))}</ol>
      : <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Tidak ada pelajaran.</p>}</section>
}

function Lesson({ data, kind, card, now }: { data: Published; kind: Choice['kind']; card: Card; now: boolean }) {
  const subject = byId(data.subjects, card.subject)!, names = (list: { id: number; name: string }[], ids: number[]) => ids.map(id => byId(list, id)?.name).join(' + ')
  const classes = names(data.classes, card.classes), teachers = names(data.teachers, card.teachers), rooms = names(data.rooms, card.rooms)
  // A class sees who teaches, and which classes come together; a teacher sees the class.
  const lines = [kind !== 'class' || card.classes.length > 1 ? classes : '', kind !== 'teacher' || card.teachers.length > 1 ? teachers : ''].filter(Boolean)
  return <li aria-current={now ? 'time' : undefined} className={cn('flex gap-3 overflow-hidden rounded-lg border border-l-4 bg-card px-3 py-2.5 md:flex-col md:gap-1', now && 'ring-2 ring-primary')} style={{ borderLeftColor: `hsl(${HUES[subject.color] ?? 0} 55% 55%)` }}>
    <p className="w-12 shrink-0 text-sm tabular-nums md:flex md:w-auto md:gap-1 md:text-xs md:text-muted-foreground"><span className="block font-medium">{clock(card.start)}</span><span aria-hidden className="max-md:hidden">–</span><span className="block text-muted-foreground">{clock(card.end)}</span></p>
    <div className="min-w-0 flex-1 text-sm"><p className="font-semibold break-words">{subject.name}</p>{lines.map(line => <p key={line} className="break-words">{line}</p>)}{kind !== 'room' && rooms && <p className="flex items-start gap-1 text-muted-foreground"><MapPin aria-label="Ruang" className="mt-0.5 size-3.5 shrink-0" />{rooms}</p>}
      <p className="text-xs text-muted-foreground">Jam {card.period}{card.length > 1 && `–${card.period + card.length - 1}`}{now && <b className="ml-2 text-primary">Sekarang</b>}</p></div></li>
}
