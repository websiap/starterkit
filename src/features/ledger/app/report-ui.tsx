/** @jsxImportSource react */
// Shared by the ledger's report pages: the period in the URL, the toolbar (period, copy, print), and printing.
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { CopyTsv } from '@/ui/CopyTsv'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { formatRange, presetRange, type DateRange } from '@/ui/period'
import { useSiteTitle } from '@/ui/site'
import { isDate } from '../contract'
import { escapeHtml as e, printHtml } from './print'
import { formatDate, useBooksState } from './ui'

type Cell = string | number | null | undefined

/** The report period from `?from=&to=` (this month by default) and a setter that keeps the other parameters. */
export function useReportPeriod() {
  const [params, setParams] = useSearchParams()
  const { data: books } = useBooksState()
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const from = params.get('from')
  const to = params.get('to')
  const period: DateRange = isDate(from) && isDate(to) && from <= to ? { from, to } : presetRange('this_month', today, fiscal)
  const setPeriod = (range: DateRange) => setParams((current) => {
    const next = new URLSearchParams(current)
    next.set('from', range.from); next.set('to', range.to)
    return next
  }, { replace: true })
  return { period, setPeriod, today, fiscal, params, setParams, query: `from=${period.from}&to=${period.to}` }
}

/** The date of a report "as of" a day, from `?date=` (today by default), and a setter that keeps the other parameters. */
export function useAsOfDate() {
  const [params, setParams] = useSearchParams()
  const { data: books } = useBooksState()
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const asked = params.get('date')
  const date = isDate(asked) ? asked : today
  const setDate = (next: string) => { if (isDate(next)) setParams((current) => { const copy = new URLSearchParams(current); copy.set('date', next); return copy }, { replace: true }) }
  return { date, setDate, today, params, setParams, query: `date=${date}` }
}

/** Opens the report as a plain table in a print window: business, title, a subtitle (the period), optional lines about whom it is for, then the cells (first row is the header). */
export function printReport(business: string, title: string, subtitle: string, cells: Cell[][], numeric: (column: number) => boolean, notes: string[] = [], options: { landscape?: boolean } = {}) {
  const [head = [], ...body] = cells
  const cell = (value: Cell, column: number, tag: 'td' | 'th') => `<${tag}${numeric(column) ? ' class="num"' : ''}>${e(value === null || value === undefined ? '' : String(value))}</${tag}>`
  // The first column keeps the leading spaces that show how deep a row sits in the tree.
  printHtml(`${title} ${business}`, `<style>td:first-child{white-space:pre-wrap}</style><header><div><div class="muted">${e(business)}</div><h1>${e(title)}</h1></div><div class="muted" style="text-align:right">${e(subtitle)}${notes.map((note) => `<div>${e(note)}</div>`).join('')}</div></header>
    <table><thead><tr>${head.map((value, i) => cell(value, i, 'th')).join('')}</tr></thead><tbody>${body.map((row) => `<tr>${row.map((value, i) => cell(value, i, 'td')).join('')}</tr>`).join('')}</tbody></table>`, options)
}

/** Period picker (or, with `asOf`, a date), extra filters, copy, and print, above a report. */
export function ReportToolbar({ report, asOf, title, subtitle: given, notes, landscape, cells, numeric, children }: {
  /** A report over a period. */
  report?: ReturnType<typeof useReportPeriod>
  /** A report as of a date (instead of `report`). */
  asOf?: ReturnType<typeof useAsOfDate>
  title: string
  /** Printed under the title instead of the period (a balance sheet says "Per 31 Mar 2026"). */
  subtitle?: string
  /** Lines printed under the period (whom the report is for). */
  notes?: string[]
  /** Print the page sideways (many columns). */
  landscape?: boolean
  /** The report as cells (header first), built when copying or printing. */
  cells: () => Cell[][]
  numeric: (column: number) => boolean
  children?: ReactNode
}) {
  const business = useSiteTitle()
  const subtitle = given ?? (asOf ? `Per ${formatDate(asOf.date)}` : formatRange(report!.period))
  return <div className="flex flex-wrap items-center gap-2">
    {asOf ? <div className="flex items-center gap-2">
      <Label htmlFor="report-as-of" className="font-normal">Per tanggal</Label>
      <Input id="report-as-of" type="date" className="w-40" value={asOf.date} onChange={(event) => asOf.setDate(event.target.value)} />
    </div> : <PeriodPicker value={report!.period} onChange={report!.setPeriod} today={report!.today} fiscalStartMonth={report!.fiscal} />}
    {children}
    <div className="ml-auto flex gap-2">
      <CopyTsv rows={cells} />
      <Button variant="outline" size="sm" onClick={() => {
        try { printReport(business, title, subtitle, cells(), numeric, notes, { landscape }) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }}><Printer />Cetak</Button>
    </div>
  </div>
}
