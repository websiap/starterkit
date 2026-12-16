/** @jsxImportSource react */
// Tugas Saya (SPEC): my open cards across rooms, and checklist items assigned to me as their own rows, grouped by when
// they are due (Terlambat, Hari ini, Minggu ini, Nanti, Tanpa tenggat), as a list or a month calendar.
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, CircleCheckBig, LayoutList, ListChecks } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import type { Me } from '../contract'
import type { MyWork } from '../contract-tasks'
import { DueBadge, LabelChip } from './board/CardTile'
import { addDays, dayKey, weekday } from './format'
import { useMe } from './me'
import { useCardParam } from './RoomTasks'
import { useMyWork } from './tasks'
import { StatusIcon } from './board/BoardTools'

// The sheet carries the rich text editor: loaded when a card opens.
import { CardLoading } from './CardLoading'
import { loadCardSheet } from './warm'
const CardSheet = lazy(loadCardSheet)

type Row =
  | { kind: 'card'; id: number; cardId: number; name: string; where: string; dueAt: number | null; card: MyWork['cards'][number] }
  | { kind: 'item'; id: number; cardId: number; name: string; where: string; dueAt: number | null; roomId: number }

const GROUPS = ['overdue', 'today', 'week', 'later', 'none'] as const
type Group = (typeof GROUPS)[number]
const GROUP_LABELS: Record<Group, string> = { overdue: 'Terlambat', today: 'Hari ini', week: 'Minggu ini', later: 'Nanti', none: 'Tanpa tenggat' }

function groupOf(dueAt: number | null, timeZone: string, now: number): Group {
  if (dueAt === null) return 'none'
  if (dueAt < now) return 'overdue'
  const today = dayKey(now, timeZone)
  const day = dayKey(dueAt, timeZone)
  if (day === today) return 'today'
  return day <= addDays(today, 6 - weekday(today)) ? 'week' : 'later'
}

function RowView({ row, timeZone, onOpen }: { row: Row; timeZone: string; onOpen: (cardId: number) => void }) {
  return <li>
    <button type="button" onClick={() => onOpen(row.cardId)} className="flex w-full items-start gap-3 rounded-md px-2 py-2 text-left hover:bg-accent/50">
      {row.kind === 'card' ? <StatusIcon stage={row.card.started ? 'doing' : 'todo'} className="mt-0.5" /> : <ListChecks className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block text-sm font-medium break-words">{row.name}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {row.where}
          {row.kind === 'card' && row.card.checklist.total > 0 && <span className="inline-flex items-center gap-1"><ListChecks className="size-3" />{row.card.checklist.completed}/{row.card.checklist.total}</span>}
          {row.kind === 'card' && row.card.labelList.map(label => <LabelChip key={label.id} label={label} />)}
        </span>
      </span>
      <DueBadge dueAt={row.dueAt} open timeZone={timeZone} className="shrink-0" />
    </button>
  </li>
}

const MONTH = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })

function MonthCalendar({ rows, timeZone, onOpen }: { rows: Row[]; timeZone: string; onOpen: (cardId: number) => void }) {
  const today = dayKey(Date.now(), timeZone)
  const [month, setMonth] = useState(today.slice(0, 7))
  const first = `${month}-01`
  const days: string[] = []
  for (let day = addDays(first, -weekday(first)); day.slice(0, 7) <= month || weekday(day) !== 0; day = addDays(day, 1)) days.push(day)
  const byDay = new Map<string, Row[]>()
  for (const row of rows) if (row.dueAt !== null) { const key = dayKey(row.dueAt, timeZone); byDay.set(key, [...(byDay.get(key) ?? []), row]) }
  const shift = (step: number) => { const [y, m] = month.split('-').map(Number); const date = new Date(Date.UTC(y!, m! - 1 + step, 1)); setMonth(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`) }
  return <div className="space-y-3">
    <div className="flex items-center gap-2">
      <Button variant="outline" size="icon" className="size-8" aria-label="Bulan sebelumnya" onClick={() => shift(-1)}><ChevronLeft /></Button>
      <Button variant="outline" size="icon" className="size-8" aria-label="Bulan berikutnya" onClick={() => shift(1)}><ChevronRight /></Button>
      <Button variant="outline" size="sm" onClick={() => setMonth(today.slice(0, 7))}>Hari ini</Button>
      <h2 className="ml-1 font-semibold capitalize">{MONTH.format(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1))}</h2>
    </div>
    <div className="overflow-x-auto"><div className="grid min-w-[640px] grid-cols-7 border-r border-b">
      {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(name => <div key={name} className="border-t border-l bg-muted/60 px-1.5 py-1 text-xs font-medium text-muted-foreground">{name}</div>)}
      {days.map(day => <div key={day} className={cn('min-h-24 space-y-1 border-t border-l p-1', day.slice(0, 7) !== month && 'bg-muted/40 text-muted-foreground')}>
        <p className={cn('text-xs', day === today && 'inline-flex size-5 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground')}>{Number(day.slice(8))}</p>
        {(byDay.get(day) ?? []).map(row => <button key={`${row.kind}-${row.id}`} type="button" onClick={() => onOpen(row.cardId)}
          className={cn('block w-full truncate rounded border-l-2 bg-card px-1.5 py-0.5 text-left text-xs shadow-xs hover:bg-accent', row.kind === 'card' ? 'border-l-primary' : 'border-l-muted-foreground')}>{row.name}</button>)}
      </div>)}
    </div></div>
  </div>
}

function Content({ me, work }: { me: Me; work: MyWork }) {
  const { cardId, open, close, params, setParams } = useCardParam()
  const view = params.get('view') === 'kalender' ? 'kalender' : 'list'
  const [room, setRoom] = useState('all')
  const [label, setLabel] = useState('all')
  const timeZone = me.company.timeZone
  const rows = useMemo<Row[]>(() => [
    ...work.cards.map(card => ({ kind: 'card' as const, id: card.id, cardId: card.id, name: card.name, where: `${card.roomName} · ${card.listName}`, dueAt: card.dueAt, card })),
    ...work.items.map(item => ({ kind: 'item' as const, id: item.id, cardId: item.cardId, name: item.name, where: `di "${item.cardName}" · ${item.roomName}`, dueAt: item.dueAt, roomId: item.roomId })),
  ].filter(row => room === 'all' || String(row.kind === 'card' ? row.card.roomId : row.roomId) === room)
    .filter(row => label === 'all' || (row.kind === 'card' && row.card.labelList.some(l => l.name.toLowerCase() === label)))
    .sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity)), [work, room, label])
  const rooms = [...new Map([...work.cards.map(card => [card.roomId, card.roomName] as const), ...work.items.map(item => [item.roomId, item.roomName] as const)])]
  const labels = [...new Set(work.cards.flatMap(card => card.labelList.map(l => l.name.toLowerCase())))]
  const now = Date.now()
  const grouped = GROUPS.map(group => [group, rows.filter(row => groupOf(row.dueAt, timeZone, now) === group)] as const).filter(([, list]) => list.length)
  const setView = (next: string) => setParams(current => { const copy = new URLSearchParams(current); copy.set('view', next); return copy })

  let body: ReactNode
  if (!work.cards.length && !work.items.length) body = <EmptyState icon={CircleCheckBig} title="Tidak ada tugas untukmu" description="Tugas yang kamu ikuti di semua ruang muncul di sini, diurutkan dari yang paling mendesak." />
  else if (view === 'kalender') body = <MonthCalendar rows={rows} timeZone={timeZone} onOpen={id => open(id)} />
  else body = <div className="space-y-6">{grouped.map(([group, list]) => <section key={group} aria-label={GROUP_LABELS[group]} className="space-y-1">
    <h2 className={cn('text-sm font-semibold', group === 'overdue' && 'text-destructive')}>{GROUP_LABELS[group]} <span className="font-normal text-muted-foreground">({list.length})</span></h2>
    <ul className="divide-y rounded-lg border">{list.map(row => <RowView key={`${row.kind}-${row.id}`} row={row} timeZone={timeZone} onOpen={id => open(id)} />)}</ul>
  </section>)}{rows.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada yang cocok dengan filter.</p>}</div>

  const summary = cardId ? work.cards.find(c => c.id === cardId) : undefined
  return <div className={cardId ? 'md:pr-[min(640px,50vw)] xl:pr-[640px]' : ''}>
    <div className="space-y-6">
      <PageHeader title="Tugas Saya" description="Tugas dan item ceklis yang kamu ikuti, dari semua ruang." />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={setView}><TabsList>
          <TabsTrigger value="list"><LayoutList />List</TabsTrigger><TabsTrigger value="kalender"><CalendarDays />Kalender</TabsTrigger>
        </TabsList></Tabs>
        <Select value={room} onValueChange={setRoom}>
          <SelectTrigger className="h-9 w-48" aria-label="Ruang"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Semua ruang</SelectItem>{rooms.map(([id, name]) => <SelectItem key={id} value={String(id)}>{name}</SelectItem>)}</SelectContent>
        </Select>
        {labels.length > 0 && <Select value={label} onValueChange={setLabel}>
          <SelectTrigger className="h-9 w-40" aria-label="Label"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Semua label</SelectItem>{labels.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}</SelectContent>
        </Select>}
      </div>
      {body}
    </div>
    {cardId && <Suspense fallback={<CardLoading summary={summary} onClose={close} />}><CardSheet key={cardId} cardId={cardId} summary={summary} me={me} onClose={close} onOpen={id => open(id)} /></Suspense>}
  </div>
}

export default function TugasSaya() {
  const { data: me } = useMe()
  const { data: work } = useMyWork()
  if (!me || !work) return null
  return <Content me={me} work={work} />
}
