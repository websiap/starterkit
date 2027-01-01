/** @jsxImportSource react */
// Laporan Kinerja (SPEC): one person's report (counts, rating, advice, blockers, charts, their cards), a team table,
// and two people side by side, for a period. Members see only their own ("Rapor saya"). Every choice lives in the URL,
// so a link opens the same report; a card opens in the sheet beside the report.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useMemo, type ReactNode } from 'react'
import { BarChart3, Download, MessageSquarePlus, TriangleAlert } from 'lucide-react'
import { BarChart } from '@/ui/BarChart'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { ROLE_LABELS } from '../../access'
import type { Me } from '../../contract'
import { STATUS_LABELS, type PersonReport, type ReportOptions, type TeamReport, type TeamRow } from '../../contract-reports'
import { RATING_LABELS, type CardStatus, type ChartBar, type Counts, type Rating } from '../../reports'
import { dateFormat, dayKey, toInputValue } from '../format'
import { useMe } from '../me'
import { PersonAvatar } from '../people'
import { useCardParam } from '../RoomTasks'
import { downloadCsv } from './csv'
import { PRESETS, PRESET_LABELS, presetRange, type Preset } from './periods'
import { DatePicker } from '../DatePicker'

import { CardLoading } from '../CardLoading'
import { loadCardSheet } from '../warm'
const CardSheet = lazy(loadCardSheet)

const RATING_STYLES: Record<Rating, string> = {
  good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  fair: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  poor: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  none: 'bg-muted text-muted-foreground',
}
const STATUS_STYLES: Record<CardStatus, string> = {
  done: 'text-emerald-700 dark:text-emerald-300',
  late: 'text-destructive',
  doing: 'text-sky-700 dark:text-sky-300',
  todo: 'text-muted-foreground',
  blocked: 'text-muted-foreground line-through',
}
const TABS = ['all', 'late', 'doing', 'todo', 'done', 'blocked'] as const
type Tab = (typeof TABS)[number]
const TAB_LABELS: Record<Tab, string> = { all: 'Semua', ...STATUS_LABELS }

const number = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const percent = (part: number, whole: number) => whole ? `${Math.round((part / whole) * 100)}%` : '–'
const DAY_LABEL = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayLabel = (key: string) => DAY_LABEL.format(Date.parse(`${key}T00:00:00Z`))
/** A time for CSV files: `YYYY-MM-DD HH:mm` in the company's time zone. */
const csvTime = (at: number | null, timeZone: string) => at === null ? '' : toInputValue(at, timeZone).replace('T', ' ')

type View = 'orang' | 'tim' | 'banding'
const SORTS = { nama: 'Urut nama', skor: 'Skor tertinggi', terlambat: 'Terlambat terbanyak' } as const
type Sort = keyof typeof SORTS

/** The report's choices, read from and written to the URL. */
function useChoices(me: Me, options: ReportOptions) {
  const { params, setParams } = useCardParam()
  const today = dayKey(Date.now(), me.company.timeZone)
  const preset = (PRESETS as readonly string[]).includes(params.get('periode') ?? '') ? params.get('periode') as Preset : 'minggu-ini'
  const range = preset === 'pilih' && params.get('dari') && params.get('sampai')
    ? { from: params.get('dari')!, to: params.get('sampai')! }
    : presetRange(preset, today)
  const allowed = (id: number) => options.people.some(person => person.id === id) ? id : null
  const set = (changes: Record<string, string | null>) => setParams(current => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) if (value === null) next.delete(key); else next.set(key, value)
    return next
  })
  return {
    preset, ...range,
    chart: params.get('grafik') === 'mingguan' ? 'week' as const : 'day' as const,
    room: params.get('ruang'),
    // Someone I may not see a report of (an old link): myself instead.
    person: allowed(Number(params.get('orang'))) ?? me.id,
    other: allowed(Number(params.get('banding'))),
    view: (['tim', 'banding'].includes(params.get('tampilan') ?? '') ? params.get('tampilan') : 'orang') as View,
    tab: (TABS as readonly string[]).includes(params.get('status') ?? '') ? params.get('status') as Tab : 'all',
    sort: (params.get('urut') ?? 'nama') in SORTS ? (params.get('urut') ?? 'nama') as Sort : 'nama',
    set,
  }
}
type Choices = ReturnType<typeof useChoices>

const queryOf = (choices: Choices) => `from=${choices.from}&to=${choices.to}&chart=${choices.chart}${choices.room ? `&room=${choices.room}` : ''}`
const usePersonReport = (choices: Choices, person: number | null) => useQuery<PersonReport>({
  queryKey: [`/api/ruangtim/reports?${queryOf(choices)}&person=${person}`], enabled: person !== null, placeholderData: keepPreviousData,
})

// ---- Filters ----

function Filters({ choices, options, me }: { choices: Choices; options: ReportOptions; me: Me }) {
  const pick = (preset: string) => {
    if (preset !== 'pilih') return choices.set({ periode: preset, dari: null, sampai: null })
    choices.set({ periode: 'pilih', dari: choices.from, sampai: choices.to })
  }
  const setDay = (key: 'dari' | 'sampai', value: string) => {
    if (!value) return
    const from = key === 'dari' ? value : choices.from
    const to = key === 'sampai' ? value : choices.to
    choices.set({ periode: 'pilih', dari: from <= to ? from : to, sampai: from <= to ? to : from })
  }
  return <div className="flex flex-wrap items-center gap-2">
    <Select value={choices.preset} onValueChange={pick}>
      <SelectTrigger className="h-9 w-44" aria-label="Periode"><SelectValue /></SelectTrigger>
      <SelectContent>{PRESETS.map(preset => <SelectItem key={preset} value={preset}>{PRESET_LABELS[preset]}</SelectItem>)}</SelectContent>
    </Select>
    {choices.preset === 'pilih' && <>
      <DatePicker value={choices.from} clearable={false} timeZone={me.company.timeZone} label="Dari tanggal" onChange={value => setDay("dari", value)} />
      <span className="text-sm text-muted-foreground">s.d.</span>
      <DatePicker value={choices.to} clearable={false} timeZone={me.company.timeZone} label="Sampai tanggal" onChange={value => setDay("sampai", value)} />
    </>}
    {choices.preset !== 'pilih' && <span className="text-sm text-muted-foreground">{dayLabel(choices.from)} – {dayLabel(choices.to)}</span>}
    {choices.view !== 'tim' && <Select value={choices.chart === 'week' ? 'mingguan' : 'harian'} onValueChange={value => choices.set({ grafik: value === 'harian' ? null : value })}>
      <SelectTrigger className="h-9 w-44" aria-label="Grafik"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="harian">Grafik harian</SelectItem><SelectItem value="mingguan">Grafik mingguan</SelectItem></SelectContent>
    </Select>}
    {choices.view === 'orang' && options.people.length > 1 && <PersonSelect label="Orang" options={options} value={choices.person} onChange={id => choices.set({ orang: id === me.id ? null : String(id) })} />}
    <Select value={choices.room ?? 'all'} onValueChange={value => choices.set({ ruang: value === 'all' ? null : value })}>
      <SelectTrigger className="h-9 w-48" aria-label="Ruang"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Semua ruang</SelectItem>
        {options.rooms.map(room => <SelectItem key={room.id} value={String(room.id)}>{room.name}{room.archived ? ' (arsip)' : ''}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>
}

function PersonSelect({ label, options, value, onChange }: { label: string; options: ReportOptions; value: number | null; onChange: (id: number) => void }) {
  return <Select value={value ? String(value) : ''} onValueChange={id => onChange(Number(id))}>
    <SelectTrigger className="h-9 w-52" aria-label={label}><SelectValue placeholder="Pilih orang" /></SelectTrigger>
    <SelectContent>{options.people.map(person => <SelectItem key={person.id} value={String(person.id)}>{person.fullName}</SelectItem>)}</SelectContent>
  </Select>
}

// ---- One person ----

export function RatingBadge({ rating, score }: { rating: Rating; score?: number }) {
  return <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-sm font-medium', RATING_STYLES[rating])}>
    {RATING_LABELS[rating]}{score !== undefined && rating !== 'none' && <span className="tabular-nums opacity-75">{number.format(score)}</span>}
  </span>
}

function Tiles({ counts, tab, onTab }: { counts: Counts; tab?: Tab; onTab?: (tab: Tab) => void }) {
  const tiles: [Tab, string, number, string?][] = [
    ['all', 'Semua', counts.total],
    ['doing', STATUS_LABELS.doing, counts.doing],
    ['todo', STATUS_LABELS.todo, counts.todo, percent(counts.todo, counts.total)],
    ['late', 'Terlambat', counts.late],
    ['done', 'Selesai', counts.done, percent(counts.done, counts.total)],
    ['blocked', 'Batal', counts.blocked],
  ]
  return <div className="grid grid-cols-3 gap-2 @xl:grid-cols-6">
    {tiles.map(([key, label, value, hint]) => {
      const body = <>
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span className={cn('block text-xl font-semibold tabular-nums', key !== 'all' && key !== 'blocked' && value > 0 && STATUS_STYLES[key as CardStatus])}>{value}</span>
        {hint && <span className="block text-xs text-muted-foreground tabular-nums">{hint}</span>}
      </>
      const classes = cn('rounded-lg border bg-card px-3 py-2 text-left', tab === key && 'border-primary ring-1 ring-primary')
      return onTab
        ? <button key={key} type="button" className={cn(classes, 'hover:bg-accent/50')} aria-pressed={tab === key} onClick={() => onTab(key)}>{body}</button>
        : <div key={key} className={classes}>{body}</div>
    })}
  </div>
}

function Summary({ report, tab, onTab, onOpen }: { report: PersonReport; tab?: Tab; onTab?: (tab: Tab) => void; onOpen: (cardId: number, followUp?: boolean) => void }) {
  const { person, counts } = report
  return <section className="@container space-y-4 rounded-xl border p-4" aria-label={`Laporan ${person.fullName}`}>
    <div className="flex flex-wrap items-center gap-3">
      <PersonAvatar id={person.id} name={person.fullName} className="size-10" />
      <div className="min-w-0 flex-1"><p className="font-semibold">{person.fullName}</p><p className="text-sm text-muted-foreground">{ROLE_LABELS[person.role]}</p></div>
      <div className="text-right"><p className="text-xs text-muted-foreground">Penilaian</p><RatingBadge rating={report.rating} score={report.score} /></div>
    </div>
    <Tiles counts={counts} tab={tab} onTab={onTab} />
    <div className="space-y-2 text-sm">
      <p><span className="font-medium">Saran:</span> {report.advice}{counts.doneLate > 0 && ` ${counts.doneLate} tugas selesai setelah tenggatnya.`}</p>
      {report.blockers.length > 0 && <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-medium">Penghambat:</span>
        {report.blockers.map(blocker => <button key={blocker.cardId} type="button" onClick={() => onOpen(blocker.cardId, true)} title="Tindak lanjuti: buka kartu dengan kotak komentar"
          className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-left text-amber-900 hover:underline dark:bg-amber-950 dark:text-amber-200">
          <TriangleAlert className="size-3.5 shrink-0" />“{blocker.name}” {blocker.kind === 'notStarted' ? 'belum dikerjakan' : 'dikerjakan'} {blocker.days} hari
        </button>)}
      </div>}
    </div>
  </section>
}

/** Counts on the axis: whole numbers only (a half tick stays blank). */
const whole = (value: number) => Number.isInteger(value) ? String(value) : ''

function Charts({ chart, unit }: { chart: ChartBar[]; unit: 'day' | 'week' }) {
  // Short axis labels: the day of the month, with the month on the first bar and where a month starts.
  const label = (bar: ChartBar, index: number) => index === 0 || bar.key.slice(5, 7) !== chart[index - 1]!.key.slice(5, 7) ? dayLabel(bar.key) : String(Number(bar.key.slice(8)))
  const per = unit === 'week' ? 'per minggu' : 'per hari'
  const title = (bar: ChartBar) => unit === 'week' ? `Minggu mulai ${dayLabel(bar.key)}` : dayLabel(bar.key)
  return <div className="@container"><div className="grid gap-4 @2xl:grid-cols-2">
    <div className="space-y-2 rounded-xl border p-4">
      <h3 className="text-sm font-medium">Selesai {per}</h3>
      <BarChart label={`Tugas selesai ${per}`} height={140} format={whole} className="[&_rect]:fill-emerald-600" empty="Belum ada tugas selesai."
        data={chart.map((bar, index) => ({ label: label(bar, index), value: bar.done, detail: `${title(bar)}: ${bar.done} selesai` }))} />
    </div>
    <div className="space-y-2 rounded-xl border p-4">
      <h3 className="text-sm font-medium">Jadi terlambat {per}</h3>
      <BarChart label={`Tugas yang lewat tenggat ${per}`} height={140} format={whole} className="[&_rect]:fill-destructive" empty="Tidak ada yang lewat tenggat."
        data={chart.map((bar, index) => ({ label: label(bar, index), value: bar.late, detail: `${title(bar)}: ${bar.late} lewat tenggat` }))} />
    </div>
  </div></div>
}

function CardTable({ report, tab, onTab, onOpen, timeZone }: { report: PersonReport; tab: Tab; onTab: (tab: Tab) => void; onOpen: (cardId: number, followUp?: boolean) => void; timeZone: string }) {
  const rows = tab === 'all' ? report.cards : report.cards.filter(row => row.status === tab)
  const date = dateFormat(timeZone)
  const count = (key: Tab) => key === 'all' ? report.cards.length : report.cards.filter(row => row.status === key).length
  return <section className="space-y-2" aria-label="Rangkuman tugas">
    <div className="overflow-x-auto"><Tabs value={tab} onValueChange={value => onTab(value as Tab)}><TabsList>
      {TABS.map(key => <TabsTrigger key={key} value={key}>{TAB_LABELS[key]} <span className="tabular-nums text-muted-foreground">{count(key)}</span></TabsTrigger>)}
    </TabsList></Tabs></div>
    {rows.length === 0 ? <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Tidak ada tugas di sini.</p>
      : <div className="rounded-lg border">
        <ul role="list" className="divide-y sm:hidden">{rows.map(row => <li key={row.id} className="cursor-pointer space-y-2 p-3.5 hover:bg-muted/30" onClick={() => onOpen(row.id)}>
          <button type="button" className="block w-full text-left text-sm leading-snug font-medium break-words hover:underline" onClick={event => { event.stopPropagation(); onOpen(row.id) }}>{row.name}</button>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className={cn('font-medium', STATUS_STYLES[row.status])}>{STATUS_LABELS[row.status]}</span>
            <span className="text-muted-foreground tabular-nums">Tenggat: {row.dueAt === null ? '–' : date.format(row.dueAt)}</span>
          </div>
          <p className="text-xs break-words text-muted-foreground">{row.roomName} · {row.listName}</p>
          {row.doneAt !== null && <p className="text-xs text-muted-foreground tabular-nums">
            Selesai: {date.format(row.doneAt)}{row.dueAt !== null && row.doneAt > row.dueAt && <span className="ml-1 text-destructive">telat</span>}
          </p>}
          <Button variant="outline" size="sm" onClick={event => { event.stopPropagation(); onOpen(row.id, true) }}><MessageSquarePlus />Tindak lanjuti</Button>
        </li>)}</ul>
        <div className="hidden overflow-x-auto sm:block"><Table>
          <TableHeader><TableRow><TableHead>Tugas</TableHead><TableHead>Ruang · list</TableHead><TableHead>Status</TableHead><TableHead>Tenggat</TableHead><TableHead>Selesai</TableHead><TableHead><span className="sr-only">Tindak lanjuti</span></TableHead></TableRow></TableHeader>
          <TableBody>{rows.map(row => <TableRow key={row.id} className="cursor-pointer" onClick={() => onOpen(row.id)}>
            <TableCell className="max-w-72"><button type="button" className="text-left font-medium break-words hover:underline" onClick={event => { event.stopPropagation(); onOpen(row.id) }}>{row.name}</button></TableCell>
            <TableCell className="text-muted-foreground">{row.roomName} · {row.listName}</TableCell>
            <TableCell className={STATUS_STYLES[row.status]}>{STATUS_LABELS[row.status]}</TableCell>
            <TableCell className="tabular-nums">{row.dueAt === null ? '–' : date.format(row.dueAt)}</TableCell>
            <TableCell className="tabular-nums">{row.doneAt === null ? '–' : date.format(row.doneAt)}{row.doneAt !== null && row.dueAt !== null && row.doneAt > row.dueAt && <span className="ml-1 text-xs text-destructive">telat</span>}</TableCell>
            <TableCell className="text-right"><Button variant="ghost" size="sm" className="h-7 px-2" onClick={event => { event.stopPropagation(); onOpen(row.id, true) }}><MessageSquarePlus />Tindak lanjuti</Button></TableCell>
          </TableRow>)}</TableBody>
        </Table></div>
      </div>}
    {report.more && <p className="text-xs text-muted-foreground">Hanya 1.000 tugas pertama yang ditampilkan.</p>}
  </section>
}

function personCsv(report: PersonReport, timeZone: string) {
  downloadCsv(`laporan-${report.person.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${report.period.from}-${report.period.to}.csv`, [
    ['Tugas', 'Ruang', 'List', 'Status', 'Tenggat', 'Selesai pada'],
    ...report.cards.map(row => [row.name, row.roomName, row.listName, STATUS_LABELS[row.status], csvTime(row.dueAt, timeZone), csvTime(row.doneAt, timeZone)]),
  ])
}

function PersonView({ me, choices, onOpen }: { me: Me; choices: Choices; onOpen: (cardId: number, followUp?: boolean) => void }) {
  const { data: report, error } = usePersonReport(choices, choices.person)
  if (error) return <EmptyState icon={BarChart3} title="Laporan tidak bisa dibuka" description={error.message} />
  if (!report) return <Loading />
  return <div className="space-y-4">
    <Summary report={report} tab={choices.tab} onTab={tab => choices.set({ status: tab === 'all' ? null : tab })} onOpen={onOpen} />
    <Charts chart={report.chart} unit={choices.chart} />
    <div className="flex justify-end"><Button variant="outline" size="sm" onClick={() => personCsv(report, me.company.timeZone)}><Download />Unduh CSV</Button></div>
    <CardTable report={report} tab={choices.tab} onTab={tab => choices.set({ status: tab === 'all' ? null : tab })} onOpen={onOpen} timeZone={me.company.timeZone} />
  </div>
}

// ---- Team ----

function teamCsv(team: TeamReport) {
  downloadCsv(`laporan-tim-${team.period.from}-${team.period.to}.csv`, [
    ['Nama', 'Peran', 'Selesai', 'Terlambat', 'Sesuai jadwal', 'Tanpa tenggat', 'Batal', 'Selesai lewat tenggat', 'Skor', 'Penilaian'],
    ...team.rows.map(({ person, counts, score, rating }) => [person.fullName, ROLE_LABELS[person.role], counts.done, counts.late, counts.doing, counts.todo,
      counts.blocked, counts.doneLate, rating === 'none' ? '' : score.toFixed(2), RATING_LABELS[rating]]),
  ])
}


function TeamView({ choices }: { choices: Choices }) {
  const { data: team, error } = useQuery<TeamReport>({ queryKey: [`/api/ruangtim/reports/team?${queryOf(choices)}`], placeholderData: keepPreviousData })
  const sort = choices.sort
  const rows = useMemo(() => [...(team?.rows ?? [])].sort((a, b) => sort === 'terlambat' ? b.counts.late - a.counts.late
    : sort === 'skor' ? rank(b) - rank(a) : 0), [team, sort])
  if (error) return <EmptyState icon={BarChart3} title="Laporan tim tidak bisa dibuka" description={error.message} />
  if (!team) return <Loading />
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Select value={sort} onValueChange={value => choices.set({ urut: value === 'nama' ? null : value })}>
        <SelectTrigger className="h-9 w-48" aria-label="Urutkan"><SelectValue /></SelectTrigger>
        <SelectContent>{(Object.keys(SORTS) as Sort[]).map(key => <SelectItem key={key} value={key}>{SORTS[key]}</SelectItem>)}</SelectContent>
      </Select>
      <Button variant="outline" size="sm" onClick={() => teamCsv(team)}><Download />Unduh CSV</Button>
    </div>
    <div className="overflow-x-auto rounded-lg border"><Table>
      <TableHeader><TableRow>
        <TableHead className="sticky left-0 z-10 max-w-[9.5rem] bg-background shadow-[1px_0_0_var(--border)] sm:static sm:max-w-none sm:shadow-none">Nama</TableHead><TableHead className="text-right">Selesai</TableHead><TableHead className="text-right">Terlambat</TableHead>
        <TableHead className="text-right">Sesuai jadwal</TableHead><TableHead className="text-right">Tanpa tenggat</TableHead><TableHead className="text-right">Batal</TableHead><TableHead>Penilaian</TableHead>
      </TableRow></TableHeader>
      <TableBody>{rows.map(row => <TableRow key={row.person.id} className="cursor-pointer" onClick={() => choices.set({ tampilan: null, orang: String(row.person.id), status: null })}>
        <TableCell className="sticky left-0 z-10 max-w-[9.5rem] bg-background shadow-[1px_0_0_var(--border)] sm:static sm:max-w-none sm:shadow-none"><span className="flex items-center gap-2"><PersonAvatar id={row.person.id} name={row.person.fullName} className="size-7 shrink-0" />
          <span className="min-w-0"><button type="button" className="text-left leading-tight font-medium break-words hover:underline" onClick={event => { event.stopPropagation(); choices.set({ tampilan: null, orang: String(row.person.id), status: null }) }}>{row.person.fullName}</button>
            <span className="block text-xs text-muted-foreground">{ROLE_LABELS[row.person.role]}</span></span></span></TableCell>
        <TableCell className="text-right tabular-nums">{row.counts.done}{row.counts.total > 0 && <span className="ml-1 text-xs text-muted-foreground">{percent(row.counts.done, row.counts.total)}</span>}</TableCell>
        <TableCell className={cn('text-right tabular-nums', row.counts.late > 0 && 'text-destructive')}>{row.counts.late}</TableCell>
        <TableCell className="text-right tabular-nums">{row.counts.doing}</TableCell>
        <TableCell className="text-right tabular-nums">{row.counts.todo}</TableCell>
        <TableCell className="text-right tabular-nums text-muted-foreground">{row.counts.blocked}</TableCell>
        <TableCell><RatingBadge rating={row.rating} score={row.score} /></TableCell>
      </TableRow>)}</TableBody>
    </Table></div>
    <p className="text-xs text-muted-foreground">Klik nama untuk membuka laporannya. Skor = (3 × Selesai + Sesuai jadwal − 2 × Terlambat) ÷ jumlah tugas; Bagus ≥ 1,5, Cukup ≥ 0,5.</p>
  </div>
}
/** Rated people first, by score. */
const rank = (row: TeamRow) => row.rating === 'none' ? -Infinity : row.score

// ---- Two people ----

function CompareView({ choices, options, onOpen }: { choices: Choices; options: ReportOptions; onOpen: (cardId: number, followUp?: boolean) => void }) {
  const first = usePersonReport(choices, choices.person)
  const second = usePersonReport(choices, choices.other)
  const column = (report: PersonReport | undefined, loading: boolean) => report ? <div className="space-y-4">
    <Summary report={report} onOpen={onOpen} />
    <Charts chart={report.chart} unit={choices.chart} />
  </div> : loading ? <Loading /> : <EmptyState title="Pilih orang kedua" description="Bandingkan dua orang di periode yang sama." />
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <PersonSelect label="Orang pertama" options={options} value={choices.person} onChange={id => choices.set({ orang: String(id) })} />
      <span className="text-sm text-muted-foreground">dengan</span>
      <PersonSelect label="Orang kedua" options={options} value={choices.other} onChange={id => choices.set({ banding: String(id) })} />
    </div>
    <div className="grid gap-4 xl:grid-cols-2">{column(first.data, first.isLoading)}{column(second.data, second.isLoading)}</div>
  </div>
}

function Loading() {
  return <div className="h-48 animate-pulse rounded-xl border bg-muted/40" aria-label="Memuat laporan" />
}

function Content({ me, options }: { me: Me; options: ReportOptions }) {
  const choices = useChoices(me, options)
  const { cardId, setParams, params } = useCardParam()
  // A card opens in the sheet; "Tindak lanjuti" opens it with the comment box focused.
  const open = (id: number, followUp = false) => setParams(current => {
    const next = new URLSearchParams(current)
    next.set('kartu', String(id))
    if (followUp) next.set('komentar', '1'); else next.delete('komentar')
    return next
  })
  const close = () => setParams(current => { const next = new URLSearchParams(current); next.delete('kartu'); next.delete('komentar'); return next })
  const view: View = options.team ? choices.view : 'orang'
  let body: ReactNode
  if (view === 'tim') body = <TeamView choices={choices} />
  else if (view === 'banding') body = <CompareView choices={choices} options={options} onOpen={open} />
  else body = <PersonView me={me} choices={choices} onOpen={open} />
  return <div className={cardId ? 'md:pr-[min(640px,50vw)] xl:pr-[640px]' : ''}>
    <div className="space-y-6">
      <PageHeader title={options.team ? 'Laporan Kinerja' : 'Rapor saya'}
        description={options.team ? 'Tugas selesai, terlambat, dan yang masih berjalan per orang.' : 'Tugas yang kamu ikuti: selesai, terlambat, dan yang masih berjalan.'} />
      {options.team && <Tabs value={view} onValueChange={value => choices.set({ tampilan: value === 'orang' ? null : value, status: null })}><TabsList>
        <TabsTrigger value="orang">Per orang</TabsTrigger><TabsTrigger value="tim">Tim</TabsTrigger><TabsTrigger value="banding">Bandingkan</TabsTrigger>
      </TabsList></Tabs>}
      <Filters choices={{ ...choices, view }} options={options} me={me} />
      {body}
    </div>
    {cardId && <Suspense fallback={<CardLoading onClose={close} />}><CardSheet key={`${cardId}-${params.get('komentar') ?? ''}`} cardId={cardId} me={me} onClose={close} onOpen={id => open(id)} focusComment={params.get('komentar') === '1'} /></Suspense>}
  </div>
}

export default function Laporan() {
  const { data: me } = useMe()
  const { data: options } = useQuery<ReportOptions>({ queryKey: ['/api/ruangtim/reports/options'], staleTime: 60_000 })
  if (!me || !options) return null
  return <Content me={me} options={options} />
}
