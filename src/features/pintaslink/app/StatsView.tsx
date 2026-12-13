/** @jsxImportSource react */
import { useMemo } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { MousePointerClick, QrCode, Users } from 'lucide-react'
import { addDays, isDay, OTHER, STATS_DEFAULT_DAYS, type Dimension, type Share, type Stats } from '@/features/pintaslink/contract'
import { BarChart, type BarDatum } from '@/ui/BarChart'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { StatCard } from '@/ui/StatCard'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { todayIn } from '@/ui/period'
import { usePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'

export const number = new Intl.NumberFormat('id-ID')
const percent = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 0 })
const shortDay = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const countries = new Intl.DisplayNames(['id'], { type: 'region' })
const LENGTHS = [7, 30, 90]

/** The period in the page's URL (`from`, `to`), the last 30 days by default. */
export function usePeriod() {
  const [params, setParams] = useSearchParams()
  const today = todayIn(String(usePublicSettings()['pintaslink.timezone'] || 'Asia/Jakarta'))
  const from = params.get('from')
  const to = params.get('to')
  const range = isDay(from) && isDay(to) && from <= to ? { from, to } : { from: addDays(today, 1 - STATS_DEFAULT_DAYS), to: today }
  const setRange = (next: { from: string; to: string }) => setParams((current) => { const params = new URLSearchParams(current); params.set('from', next.from); params.set('to', next.to); return params }, { replace: true })
  return { today, range, setRange, query: `?${new URLSearchParams(range)}` }
}

export function PeriodBar({ today, range, setRange }: Omit<ReturnType<typeof usePeriod>, 'query'>) {
  return <div className="flex flex-wrap items-center gap-2">
    <div className="flex rounded-md border p-0.5" role="group" aria-label="Rentang waktu">
      {LENGTHS.map((days) => {
        const active = range.to === today && range.from === addDays(today, 1 - days)
        return <Button key={days} type="button" size="sm" variant={active ? 'secondary' : 'ghost'} aria-pressed={active} onClick={() => setRange({ from: addDays(today, 1 - days), to: today })}>{days} hari</Button>
      })}
    </div>
    <PeriodPicker value={range} onChange={setRange} today={today} />
  </div>
}

const CARDS: { dimension: Dimension; title: string; unknown: string; hint?: string; name?: (value: string) => string }[] = [
  { dimension: 'referrer', title: 'Asal kunjungan', unknown: 'Langsung / tidak diketahui', hint: 'Kebanyakan aplikasi chat tidak memberi tahu asalnya.' },
  { dimension: 'device', title: 'Perangkat', unknown: 'Tidak diketahui' },
  { dimension: 'browser', title: 'Browser', unknown: 'Tidak diketahui' },
  { dimension: 'country', title: 'Negara', unknown: 'Tidak diketahui', name: (code) => { try { return countries.of(code) ?? code } catch { return code } } },
  { dimension: 'city', title: 'Kota', unknown: 'Tidak diketahui', hint: 'Perkiraan dari jaringan pengunjung, bisa meleset.' },
]

/** Labelled bars, the longest first, each with its count and share. */
export function ShareList({ shares, label }: { shares: { key: string; label: React.ReactNode; visits: number }[]; label: string }) {
  const total = shares.reduce((sum, share) => sum + share.visits, 0)
  const max = Math.max(1, ...shares.map((share) => share.visits))
  if (!total) return <p className="text-sm text-muted-foreground">Belum ada data.</p>
  return <ul className="space-y-3" aria-label={label}>
    {shares.map((share) => <li key={share.key} className="space-y-1 text-sm">
      <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate">{share.label}</span><span className="shrink-0 tabular-nums">{number.format(share.visits)} <span className="text-muted-foreground">· {percent.format(share.visits / total)}</span></span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${(share.visits / max) * 100}%` }} /></div>
    </li>)}
  </ul>
}

/** The bars of a period: one per day, or one per week when there are too many days to tell apart. */
function bars(stats: Stats): BarDatum[] {
  const size = stats.days.length > 100 ? 7 : 1
  const name = (day: string) => shortDay.format(new Date(`${day}T00:00:00Z`))
  return Array.from({ length: Math.ceil(stats.days.length / size) }, (_, i) => {
    const days = stats.days.slice(i * size, (i + 1) * size)
    const clicks = days.reduce((sum, day) => sum + day.clicks, 0)
    const scans = days.reduce((sum, day) => sum + day.scans, 0)
    return { label: days.length > 1 ? `${name(days[0]!.day)}–${name(days.at(-1)!.day)}` : name(days[0]!.day), value: clicks + scans, detail: `${number.format(clicks)} klik · ${number.format(scans)} scan QR` }
  })
}

/** Totals, the chart, and the breakdowns of `endpoint` (all links, or one). `compact` leaves out the breakdowns. */
export function StatsView({ endpoint, compact = false, children }: { endpoint: string; compact?: boolean; children?: (stats: Stats) => React.ReactNode }) {
  const { data: stats, error, isPlaceholderData } = useQuery<Stats>({ queryKey: [endpoint], placeholderData: keepPreviousData })
  const chart = useMemo(() => stats ? bars(stats) : [], [stats])
  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  const list = (card: typeof CARDS[number], shares: Share[]) => shares.map(({ value, visits }) => ({
    key: value || '?', visits, label: value === OTHER ? 'Lainnya' : value === '' ? card.unknown : card.name?.(value) ?? value,
  }))
  return <div className={cn('space-y-4 transition-opacity', isPlaceholderData && 'opacity-60')} aria-busy={isPlaceholderData}>
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
      <StatCard label="Klik" icon={MousePointerClick} loading={!stats} value={number.format(stats?.totals.clicks ?? 0)} />
      <StatCard label="Scan QR" icon={QrCode} loading={!stats} value={number.format(stats?.totals.scans ?? 0)} />
      <StatCard label="Pengunjung harian" icon={Users} className="col-span-2 sm:col-span-1" loading={!stats} value={number.format(stats?.totals.visitors ?? 0)} hint="Orang yang kembali di hari lain dihitung lagi." />
    </div>
    <Card>
      <CardHeader><CardTitle>Kunjungan {chart.length && stats && stats.days.length > 100 ? 'per minggu' : 'per hari'}</CardTitle><CardDescription>Klik dan scan QR. Pratinjau link dan bot tidak dihitung.</CardDescription></CardHeader>
      <CardContent>{stats ? <BarChart data={chart} label="Kunjungan" format={(value) => number.format(value)} height={220} empty="Belum ada kunjungan pada rentang ini." /> : <Skeleton className="h-[220px]" />}</CardContent>
    </Card>
    {stats && children?.(stats)}
    {!compact && stats && <div className="grid gap-4 md:grid-cols-2">
      {CARDS.map((card) => <Card key={card.dimension}>
        <CardHeader><CardTitle>{card.title}</CardTitle>{card.hint && <CardDescription>{card.hint}</CardDescription>}</CardHeader>
        <CardContent><ShareList label={card.title} shares={list(card, stats.breakdown[card.dimension])} /></CardContent>
      </Card>)}
    </div>}
  </div>
}
