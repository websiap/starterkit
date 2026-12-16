/** @jsxImportSource react */
// Aktivitas (SPEC): what happened in the rooms I see, newest first, grouped by day, with filters for period, feature,
// room, and person (leaders). Each line links to its item; a card opens in the sheet beside the feed.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { Activity } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { Me } from '../contract'
import { ACTIVITY_FEATURES, type ActivityFeature, type ActivityLine, type ActivityOptions, type ActivityPage } from '../contract-activity'
import { addDays, dayKey } from './format'
import { useMe } from './me'
import { PersonAvatar } from './people'
import { useCardParam } from './RoomTasks'
import { PRESETS, PRESET_LABELS, presetRange, type Preset } from './reports/periods'
import { DatePicker } from './DatePicker'

import { CardLoading } from './CardLoading'
import { loadCardSheet } from './warm'
const CardSheet = lazy(loadCardSheet)

const DAY_HEADING = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const timeOf = (timeZone: string) => new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone })
const CARD_LINK = /^\/app\/ruang\/\d+\/tugas\?kartu=(\d+)$/

function dayHeading(key: string, today: string) {
  if (key === today) return 'Hari ini'
  if (key === addDays(today, -1)) return 'Kemarin'
  return DAY_HEADING.format(Date.parse(`${key}T00:00:00Z`))
}

function Line({ line, timeZone, onCard }: { line: ActivityLine; timeZone: string; onCard: (id: number) => void }) {
  const card = line.link ? CARD_LINK.exec(line.link) : null
  const object = line.object === null ? null : !line.link ? <em className="not-italic font-medium">{line.object}</em>
    : card ? <button type="button" className="font-medium text-primary hover:underline" onClick={() => onCard(Number(card[1]))}>{line.object}</button>
    : <Link to={line.link} className="font-medium text-primary hover:underline">{line.object}</Link>
  return <li className="flex gap-3 px-3 py-2.5">
    {line.actor ? <PersonAvatar id={line.actor.id} name={line.actor.name} className="mt-0.5 size-7" /> : <span className="mt-0.5 size-7 shrink-0 rounded-full bg-muted" />}
    <div className="min-w-0 flex-1 text-sm">
      <p className="break-words"><span className="font-medium">{line.actor?.name ?? 'Sistem'}</span> {line.verb}{object && <> {object}</>}{line.rest && (line.rest.startsWith(':') ? line.rest : ` ${line.rest}`)}</p>
      <p className="text-xs text-muted-foreground">{line.room && (line.object === null && line.link
        ? <Link to={line.link} className="hover:underline">{line.room.name}</Link> : line.room.name)} · {timeOf(timeZone).format(line.at)}</p>
    </div>
  </li>
}

type Filters = { preset: Preset | 'semua'; from: string | null; to: string | null; feature: ActivityFeature | null; room: string | null; person: string | null }

function useFilters(me: Me) {
  const { params, setParams } = useCardParam()
  const raw = params.get('periode')
  const preset: Filters['preset'] = raw && (PRESETS as readonly string[]).includes(raw) ? raw as Preset : 'semua'
  const today = dayKey(Date.now(), me.company.timeZone)
  const range = preset === 'semua' ? { from: null, to: null }
    : preset === 'pilih' && params.get('dari') && params.get('sampai') ? { from: params.get('dari'), to: params.get('sampai') } : presetRange(preset, today)
  const feature = params.get('fitur')
  const filters: Filters = {
    preset, ...range,
    feature: feature && feature in ACTIVITY_FEATURES ? feature as ActivityFeature : null,
    room: params.get('ruang'), person: params.get('orang'),
  }
  const set = (changes: Record<string, string | null>) => setParams(current => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) if (value === null) next.delete(key); else next.set(key, value)
    return next
  })
  return { filters, set, today }
}

function FilterBar({ filters, set, options }: { filters: Filters; set: (changes: Record<string, string | null>) => void; options: ActivityOptions }) {
  const timeZone = useMe().data?.company.timeZone ?? 'Asia/Jakarta'
  const setDay = (key: 'dari' | 'sampai', value: string) => {
    if (!value) return
    const from = key === 'dari' ? value : filters.from ?? value
    const to = key === 'sampai' ? value : filters.to ?? value
    set({ periode: 'pilih', dari: from <= to ? from : to, sampai: from <= to ? to : from })
  }
  return <div className="flex flex-wrap items-center gap-2">
    <Select value={filters.preset} onValueChange={value => set(value === 'pilih' ? { periode: 'pilih', dari: filters.from, sampai: filters.to } : { periode: value === 'semua' ? null : value, dari: null, sampai: null })}>
      <SelectTrigger className="h-9 w-44" aria-label="Periode"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="semua">Semua waktu</SelectItem>{PRESETS.map(preset => <SelectItem key={preset} value={preset}>{PRESET_LABELS[preset]}</SelectItem>)}</SelectContent>
    </Select>
    {filters.preset === 'pilih' && <>
      <DatePicker value={filters.from ?? ''} clearable={false} timeZone={timeZone} label="Dari tanggal" onChange={value => setDay("dari", value)} />
      <span className="text-sm text-muted-foreground">s.d.</span>
      <DatePicker value={filters.to ?? ''} clearable={false} timeZone={timeZone} label="Sampai tanggal" onChange={value => setDay("sampai", value)} />
    </>}
    <Select value={filters.feature ?? 'all'} onValueChange={value => set({ fitur: value === 'all' ? null : value })}>
      <SelectTrigger className="h-9 w-44" aria-label="Fitur"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="all">Semua fitur</SelectItem>
        {(Object.keys(ACTIVITY_FEATURES) as ActivityFeature[]).map(key => <SelectItem key={key} value={key}>{ACTIVITY_FEATURES[key].label}</SelectItem>)}</SelectContent>
    </Select>
    <Select value={filters.room ?? 'all'} onValueChange={value => set({ ruang: value === 'all' ? null : value })}>
      <SelectTrigger className="h-9 w-48" aria-label="Ruang"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="all">Semua ruang</SelectItem>
        {options.rooms.map(room => <SelectItem key={room.id} value={String(room.id)}>{room.name}{room.archived ? ' (arsip)' : ''}</SelectItem>)}</SelectContent>
    </Select>
    <Select value={filters.person ?? 'all'} onValueChange={value => set({ orang: value === 'all' ? null : value })}>
      <SelectTrigger className="h-9 w-48" aria-label="Orang"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="all">Semua orang</SelectItem>
        {options.people.map(person => <SelectItem key={person.id} value={String(person.id)}>{person.name}</SelectItem>)}</SelectContent>
    </Select>
    {(filters.preset !== 'semua' || filters.feature || filters.room || filters.person) &&
      <Button variant="ghost" size="sm" onClick={() => set({ periode: null, dari: null, sampai: null, fitur: null, ruang: null, orang: null })}>Hapus filter</Button>}
  </div>
}

function Content({ me, options }: { me: Me; options: ActivityOptions }) {
  const { filters, set, today } = useFilters(me)
  const { cardId, open, close } = useCardParam()
  const query = new URLSearchParams()
  if (filters.from && filters.to) { query.set('from', filters.from); query.set('to', filters.to) }
  if (filters.feature) query.set('feature', filters.feature)
  if (filters.room) query.set('room', filters.room)
  if (filters.person) query.set('person', filters.person)
  const base = `/api/ruangtim/activity?${query}`
  const feed = useInfiniteQuery({
    queryKey: [base],
    queryFn: ({ pageParam }) => request<ActivityPage>(pageParam ? `${base}&before=${pageParam}` : base),
    initialPageParam: null as string | null,
    getNextPageParam: (page: ActivityPage) => page.next,
  })
  const timeZone = me.company.timeZone
  const lines = feed.data?.pages.flatMap(page => page.lines) ?? []
  const days: [string, ActivityLine[]][] = []
  for (const line of lines) {
    const key = dayKey(line.at, timeZone)
    if (days.at(-1)?.[0] === key) days.at(-1)![1].push(line); else days.push([key, [line]])
  }
  return <div className={cardId ? 'md:pr-[min(640px,50vw)] xl:pr-[640px]' : ''}>
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Aktivitas" description="Apa saja yang terjadi di ruang-ruangmu, terbaru di atas." />
      <FilterBar filters={filters} set={set} options={options} />
      {feed.error ? <EmptyState icon={Activity} title="Aktivitas tidak bisa dibuka" description={feed.error.message} />
        : feed.isLoading ? <div className="h-48 animate-pulse rounded-xl border bg-muted/40" aria-label="Memuat aktivitas" />
        : !lines.length ? <EmptyState icon={Activity} title="Belum ada aktivitas" description="Tidak ada yang cocok dengan filter ini." />
        : <div className="space-y-5">
          {days.map(([key, items]) => <section key={key} aria-label={dayHeading(key, today)} className="space-y-1">
            <h2 className="text-sm font-semibold">{dayHeading(key, today)}</h2>
            <ul className="divide-y rounded-lg border">{items.map(line => <Line key={line.id} line={line} timeZone={timeZone} onCard={id => open(id)} />)}</ul>
          </section>)}
          {feed.hasNextPage && <div className="flex justify-center">
            <Button variant="outline" disabled={feed.isFetchingNextPage} onClick={() => feed.fetchNextPage()}>{feed.isFetchingNextPage ? 'Memuat…' : 'Muat lebih banyak'}</Button>
          </div>}
        </div>}
    </div>
    {cardId && <Suspense fallback={<CardLoading onClose={close} />}><CardSheet key={cardId} cardId={cardId} me={me} onClose={close} onOpen={id => open(id)} /></Suspense>}
  </div>
}

export default function Aktivitas() {
  const { data: me } = useMe()
  const { data: options, error } = useQuery<ActivityOptions>({ queryKey: ['/api/ruangtim/activity/options'], staleTime: 60_000 })
  if (error) return <div className="max-w-3xl"><EmptyState icon={Activity} title="Aktivitas hanya untuk pemimpin" description="Halaman ini untuk Super User, Administrator, dan Manager." /></div>
  if (!me || !options) return null
  return <Content me={me} options={options} />
}
