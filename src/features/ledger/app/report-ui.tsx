/** @jsxImportSource react */
// Shared by the ledger's report pages: the period in the URL, the toolbar (period, copy, print), and printing.
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { formatRange, presetRange, type DateRange } from '@/ui/period'
import { useSiteTitle } from '@/ui/site'
import { isDate } from '../contract'
import { escapeHtml as e, printHtml } from './print'
import { useBooksState } from './ui'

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

/** Opens the report as a plain table in a print window: business, title, period, then the cells (first row is the header). */
export function printReport(business: string, title: string, period: DateRange, cells: Cell[][], numeric: (column: number) => boolean) {
  const [head = [], ...body] = cells
  const cell = (value: Cell, column: number, tag: 'td' | 'th') => `<${tag}${numeric(column) ? ' class="num"' : ''}>${e(value === null || value === undefined ? '' : String(value))}</${tag}>`
  printHtml(`${title} ${business}`, `<header><div><div class="muted">${e(business)}</div><h1>${e(title)}</h1></div><div class="muted">${e(formatRange(period))}</div></header>
    <table><thead><tr>${head.map((value, i) => cell(value, i, 'th')).join('')}</tr></thead><tbody>${body.map((row) => `<tr>${row.map((value, i) => cell(value, i, 'td')).join('')}</tr>`).join('')}</tbody></table>`)
}

/** Period picker, extra filters, copy, and print, above a report. */
export function ReportToolbar({ report, title, cells, numeric, children }: {
  report: ReturnType<typeof useReportPeriod>
  title: string
  /** The report as cells (header first), built when copying or printing. */
  cells: () => Cell[][]
  numeric: (column: number) => boolean
  children?: ReactNode
}) {
  const business = useSiteTitle()
  return <div className="flex flex-wrap items-center gap-2">
    <PeriodPicker value={report.period} onChange={report.setPeriod} today={report.today} fiscalStartMonth={report.fiscal} />
    {children}
    <div className="ml-auto flex gap-2">
      <CopyTsv rows={cells} />
      <Button variant="outline" size="sm" onClick={() => {
        try { printReport(business, title, report.period, cells(), numeric) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') }
      }}><Printer />Cetak</Button>
    </div>
  </div>
}
