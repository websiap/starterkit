/** @jsxImportSource react */
// One report page (SPEC: "Laporan"): a tab per report, a period filter, the table with its total row, and CSV.
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { cn } from '@/ui/utils'
import type { Report, ReportColumn, ReportValue } from '../../contract'
import { dayValue } from '../../recurrence'
import { rupiah } from '../money'
import { PeriodSelect } from '../stats'

const PRESETS = { semua: 'Semua waktu', '7': '7 hari terakhir', '30': '30 hari terakhir', '90': '90 hari terakhir', tahun: 'Tahun ini', khusus: 'Rentang khusus' } as const
type Preset = keyof typeof PRESETS
const isPreset = (value: unknown): value is Preset => typeof value === 'string' && Object.hasOwn(PRESETS, value)
const addDays = (day: string, days: number) => new Date(dayValue(day) + days * 86_400_000).toISOString().slice(0, 10)

/** The period's local days for a preset, ending today. */
function presetRange(preset: Preset, today: string): { from: string | null; to: string | null } {
  if (preset === 'semua' || preset === 'khusus') return { from: null, to: null }
  if (preset === 'tahun') return { from: `${today.slice(0, 4)}-01-01`, to: today }
  return { from: addDays(today, 1 - Number(preset)), to: today }
}

const number = new Intl.NumberFormat('id-ID')
const percent = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 })
function show(column: ReportColumn, value: ReportValue) {
  if (value === null || value === undefined) return column.type === 'text' ? '' : '–'
  if (column.type === 'money') return rupiah(Number(value))
  if (column.type === 'number') return number.format(Number(value))
  if (column.type === 'percent') return percent.format(Number(value))
  return String(value)
}
const numeric = (column: ReportColumn) => column.type !== 'text'

/**
 * `reports` maps each report id to its title; `base` is the API path its id is appended to (`/api/laporan`), and
 * `today` the local day presets end on. The report, preset, and custom days live in the URL.
 */
export function ReportView({ reports, base, today }: { reports: Record<string, { title: string }>; base: string; today: string }) {
  const [params, setParams] = useSearchParams()
  const ids = Object.keys(reports)
  const id = ids.find((key) => key === params.get('laporan')) ?? ids[0]!
  const preset: Preset = isPreset(params.get('periode')) ? params.get('periode') as Preset : 'semua'
  const custom = { from: params.get('dari'), to: params.get('sampai') }
  const range = preset === 'khusus' ? custom : presetRange(preset, today)
  const query = new URLSearchParams()
  if (range.from) query.set('dari', range.from)
  if (range.to) query.set('sampai', range.to)
  const search = query.size ? `?${query}` : ''
  const { data, error, isPending } = useQuery<Report>({ queryKey: [`${base}/${id}${search}`], placeholderData: (previous) => previous })

  const update = (changes: Record<string, string | null>) => setParams((current) => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key) }
    return next
  }, { replace: true })

  return <div className="space-y-4">
    <Tabs value={id} onValueChange={(value) => update({ laporan: value === ids[0] ? null : value })}>
      <TabsList className="h-auto flex-wrap">{ids.map((key) => <TabsTrigger key={key} value={key}>{reports[key]!.title}</TabsTrigger>)}</TabsList>
    </Tabs>

    <div className="flex flex-wrap items-end gap-2 sm:gap-3">
      <PeriodSelect value={preset} options={PRESETS} onChange={(value) => update({ periode: value === 'semua' ? null : value, ...(value === 'khusus' ? { dari: range.from ?? today, sampai: range.to ?? today } : { dari: null, sampai: null }) })} />
      {preset === 'khusus' && <>
        <label className="min-w-0 flex-1 space-y-1 text-sm sm:flex-none"><span className="block text-muted-foreground">Dari</span>
          <Input type="date" className="w-full sm:w-40" value={custom.from ?? ''} max={custom.to ?? undefined} onChange={(e) => update({ dari: e.target.value || null })} /></label>
        <label className="min-w-0 flex-1 space-y-1 text-sm sm:flex-none"><span className="block text-muted-foreground">Sampai</span>
          <Input type="date" className="w-full sm:w-40" value={custom.to ?? ''} min={custom.from ?? undefined} onChange={(e) => update({ sampai: e.target.value || null })} /></label>
      </>}
      <Button variant="outline" className="ml-auto" asChild><a href={`${base}/${id}/ekspor${search}`} download><Download />Ekspor CSV</a></Button>
    </div>

    {data && <p className="text-sm text-muted-foreground">{data.description}</p>}
    {error ? <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
      : isPending || !data ? <Skeleton className="h-64 w-full rounded-xl" />
        : data.rows.length === 0 ? <div className="rounded-lg border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">Tidak ada data pada periode ini.</div>
          : <>
            <div className="space-y-3 sm:hidden">
              {data.total && <MobileTotalCard report={data} />}
              {data.columns[0]?.key === 'day'
                ? <MobileStickyTable report={data} />
                : <MobileCards report={data} />}
            </div>
            <div className="hidden overflow-x-auto rounded-xl border bg-card sm:block">
              <Table>
                <TableHeader><TableRow>{data.columns.map((column) => <TableHead key={column.key} className={cn(numeric(column) && 'text-right')}>{column.label}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{data.rows.map((row, i) => <TableRow key={i}>
                  {data.columns.map((column, c) => <TableCell key={column.key} className={cn(numeric(column) && 'text-right tabular-nums', c === 0 && 'font-medium')}>{show(column, row[column.key] ?? null)}</TableCell>)}
                </TableRow>)}</TableBody>
                {data.total && <TableFooter><TableRow>
                  {data.columns.map((column) => <TableCell key={column.key} className={cn('font-semibold', numeric(column) && 'text-right tabular-nums')}>{show(column, data.total![column.key] ?? null)}</TableCell>)}
                </TableRow></TableFooter>}
              </Table>
            </div>
          </>}
  </div>
}

const STATUS_BADGE_TONES: Record<string, 'success' | 'destructive' | 'secondary' | 'outline'> = {
  Aktif: 'success',
  Dibatalkan: 'destructive',
  Draf: 'secondary',
  Diarsipkan: 'outline',
}
const SHORT_KINDS = new Set(['Tiket', 'Produk', 'Pajak', 'Biaya'])

/** Summary card on phones so totals and currency are visible first without sideways scrolling. */
function MobileTotalCard({ report }: { report: Report }) {
  const total = report.total
  if (!total) return null
  const items = report.columns.slice(1).filter((col) => numeric(col) && total[col.key] !== null && total[col.key] !== undefined)
  if (items.length === 0) return null
  return <section className="space-y-3 rounded-xl border bg-muted/40 p-4" aria-label="Ringkasan total">
    <h3 className="text-xs font-medium text-muted-foreground">Ringkasan total</h3>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
      {items.map((column) => <div key={column.key} className="min-w-0 space-y-0.5">
        <dt className="text-xs text-muted-foreground">{column.label}</dt>
        <dd className="break-words font-semibold tabular-nums">{show(column, total[column.key] ?? null)}</dd>
      </div>)}
    </dl>
  </section>
}

/** Date-based reports stay a table on phones so days can be compared, with the date column fixed while scrolling. */
function MobileStickyTable({ report }: { report: Report }) {
  const [first, ...rest] = report.columns
  if (!first) return null
  return <div className="space-y-1.5">
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b bg-muted">
            <th scope="col" className="sticky left-0 z-[1] border-r border-border bg-muted px-3 py-2 text-left font-medium whitespace-nowrap text-muted-foreground">{first.label}</th>
            {rest.map((column) => <th key={column.key} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap text-muted-foreground">{column.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y">
          {report.rows.map((row, i) => <tr key={i}>
            <th scope="row" className="sticky left-0 z-[1] border-r border-border bg-card px-3 py-2 text-left font-medium whitespace-nowrap tabular-nums">{show(first, row[first.key] ?? null)}</th>
            {rest.map((column) => <td key={column.key} className={cn('px-3 py-2 whitespace-nowrap', numeric(column) && 'text-right tabular-nums')}>{show(column, row[column.key] ?? null)}</td>)}
          </tr>)}
        </tbody>
        {report.total && <tfoot>
          <tr className="border-t bg-muted font-semibold">
            <th scope="row" className="sticky left-0 z-[1] border-r border-border bg-muted px-3 py-2 text-left font-semibold whitespace-nowrap">{show(first, report.total[first.key] ?? null)}</th>
            {rest.map((column) => <td key={column.key} className={cn('px-3 py-2 font-semibold whitespace-nowrap', numeric(column) && 'text-right tabular-nums')}>{show(column, report.total![column.key] ?? null)}</td>)}
          </tr>
        </tfoot>}
      </table>
    </div>
    <p className="text-xs text-muted-foreground">Geser tabel ke samping untuk melihat semua kolom.</p>
  </div>
}

/** Entity/item reports render as cards on phones matching the 0.4.5 DataTable card style. */
function MobileCards({ report }: { report: Report }) {
  const [first, ...rest] = report.columns
  if (!first) return null
  const statusCol = rest.find((col) => col.key === 'status')
  const kindCol = rest.find((col) => col.key === 'kind')
  const dateCol = rest.find((col) => col.key === 'date')
  const metricCols = rest.filter((col) => col !== statusCol && col !== kindCol && col !== dateCol)

  return <div className="divide-y rounded-xl border bg-card">
    {report.rows.map((row, i) => {
      const statusText = statusCol ? String(row[statusCol.key] ?? '') : ''
      const kindText = kindCol ? String(row[kindCol.key] ?? '') : ''
      const dateText = dateCol ? String(row[dateCol.key] ?? '') : ''
      return <div key={i} className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="break-words text-sm font-medium">{show(first, row[first.key] ?? null)}</p>
            {dateText && <p className="break-words text-xs text-muted-foreground">{dateText}</p>}
            {kindText && (SHORT_KINDS.has(kindText)
              ? <Badge variant="outline">{kindText}</Badge>
              : <p className="break-words text-xs text-muted-foreground">{kindText}</p>)}
          </div>
          {statusText && <Badge variant={STATUS_BADGE_TONES[statusText] ?? 'outline'} className="shrink-0">{statusText}</Badge>}
        </div>
        {metricCols.length > 0 && <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
          {metricCols.map((column) => <div key={column.key} className="min-w-0 space-y-0.5">
            <dt className="text-xs text-muted-foreground">{column.label}</dt>
            <dd className="break-words font-medium tabular-nums">{show(column, row[column.key] ?? null)}</dd>
          </div>)}
        </dl>}
      </div>
    })}
  </div>
}
