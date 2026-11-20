/** @jsxImportSource react */
// What the profit and loss and the balance sheet pages share: the options kept in the URL, their controls, and the
// conversion of a statement's sections into ReportTable rows.
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import type { ReportColumn, ReportRow } from '@/ui/ReportTable'
import { formatRange } from '@/ui/period'
import { useReportPeriod } from '@/features/ledger/app/report-ui'
import { formatDate } from '@/features/ledger/app/ui'
import { parseComparison, type Comparison, type Period } from '../periods'
import type { StatementColumns } from '../contract'
import type { StatementRow, StatementSection } from '../statement'

export const COMPARISON_LABELS: Record<Comparison, string> = {
  none: 'Tanpa pembanding',
  previous: 'Periode sebelumnya',
  last_year: 'Tahun lalu',
  monthly: 'Per bulan',
}

const MONTH = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthLabel = (date: string) => MONTH.format(new Date(`${date}T00:00:00Z`))

/** The statement's options from the URL (`compare`, `detail`, `codes`, `pct`, `hide`) and a setter that keeps the rest. */
export function useStatementOptions(report: ReturnType<typeof useReportPeriod>) {
  const { params, setParams } = report
  const comparison = parseComparison(params.get('compare'))
  const set = (key: string, value: string | null) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (value === null) next.delete(key); else next.set(key, value)
    return next
  }, { replace: true })
  return {
    comparison,
    summary: params.get('detail') === 'summary',
    codes: params.get('codes') === '1',
    // The share of revenue means nothing next to twelve months.
    percent: params.get('pct') === '1' && comparison !== 'monthly',
    hideZero: params.get('hide') === '1',
    set,
    /** The part of the API query these options add. */
    query: `&compare=${comparison}${params.get('hide') === '1' ? '&hide=1' : ''}`,
  }
}
export type StatementOptions = ReturnType<typeof useStatementOptions>

/** Comparison, Ringkas/Rinci, and the switches, beside the period picker. */
export function StatementControls({ options, percent, monthly = true, zero = true }: {
  options: StatementOptions
  /** Offer the share-of-revenue column. */
  percent?: boolean
  /** Offer the monthly columns (the cash flow has none). */
  monthly?: boolean
  /** Offer "Sembunyikan nol" (the cash flow never lists accounts that did not move). */
  zero?: boolean
}) {
  const switchFor = (id: string, label: string, checked: boolean, key: string, disabled = false) => <div className="flex items-center gap-2">
    <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={(on) => options.set(key, on ? '1' : null)} />
    <Label htmlFor={id} className="font-normal">{label}</Label>
  </div>
  return <>
    <Select value={options.comparison} onValueChange={(value) => options.set('compare', value === 'none' ? null : value)}>
      <SelectTrigger className="w-full sm:w-48" aria-label="Pembanding"><SelectValue /></SelectTrigger>
      <SelectContent>{Object.entries(COMPARISON_LABELS).filter(([value]) => monthly || value !== 'monthly').map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
    </Select>
    <div className="inline-flex rounded-md border" role="group" aria-label="Tingkat rincian">
      <Button type="button" size="sm" variant={options.summary ? 'secondary' : 'ghost'} aria-pressed={options.summary} className="rounded-r-none" onClick={() => options.set('detail', 'summary')}>Ringkas</Button>
      <Button type="button" size="sm" variant={options.summary ? 'ghost' : 'secondary'} aria-pressed={!options.summary} className="rounded-l-none" onClick={() => options.set('detail', null)}>Rinci</Button>
    </div>
    {switchFor('st-codes', 'Kode akun', options.codes, 'codes')}
    {percent && switchFor('st-pct', '% pendapatan', options.percent, 'pct', options.comparison === 'monthly')}
    {zero && switchFor('st-hide', 'Sembunyikan nol', options.hideZero, 'hide')}
  </>
}

/** The table's columns: one per statement column (and, with `percent`, its share of revenue), plus the header text. */
export function statementColumns(columns: StatementColumns, kind: 'flow' | 'balance', comparison: Comparison, percent: boolean): ReportColumn[] {
  const label = (period: Period, index: number) => {
    if (columns.total && index === columns.periods.length) return 'Total'
    if (comparison === 'monthly') return monthLabel(period.to)
    return kind === 'balance' ? `Per ${formatDate(period.to)}` : formatRange(period)
  }
  const count = columns.periods.length + (columns.total ? 1 : 0)
  return Array.from({ length: count }, (_, index): ReportColumn[] => {
    const text = label(columns.periods[index] ?? columns.periods[0]!, index)
    const wide = comparison === 'monthly' ? '7.5rem' : '10rem'
    return [{ id: `c${index}`, header: text, label: text, width: wide }, ...(percent ? [{ id: `p${index}`, header: '%', label: `% ${text}`, width: '5rem' }] : [])]
  }).flat()
}

/** The amounts of one statement row (`totals`, one per column) keyed by the table's column ids, with the share of `revenue`. */
export function valuesOf(totals: readonly number[], percent: boolean, revenue: readonly number[]): Record<string, number | null> {
  const values: Record<string, number | null> = {}
  totals.forEach((total, index) => {
    values[`c${index}`] = total
    if (percent) values[`p${index}`] = revenue[index] ? Math.round((total / revenue[index]!) * 10_000) : null
  })
  return values
}

/** `12,3%` from basis points. */
export const formatPercent = (basisPoints: number) => `${(basisPoints / 100).toFixed(1).replace('.', ',')}%`

/** A section as table rows: a group of its account tree (Rinci) or one line with its total (Ringkas). */
export function sectionRow(section: StatementSection, options: { summary: boolean; codes: boolean; percent: boolean; revenue: readonly number[] }): ReportRow {
  const values = (totals: readonly number[]) => valuesOf(totals, options.percent, options.revenue)
  if (options.summary || section.rows.length === 0) return { id: `section:${section.section}`, label: section.label, kind: 'row', values: values(section.totals), clickable: false }
  const build = (rows: readonly StatementRow[], at: number): { nodes: ReportRow[]; next: number } => {
    const nodes: ReportRow[] = []
    let index = at
    while (index < rows.length && rows[index]!.depth >= rows[at]!.depth) {
      const row = rows[index]!
      const node: ReportRow = { id: String(row.id), label: row.name, text: row.code ? `${row.code} ${row.name}` : row.name, ...(options.codes && row.code ? { code: row.code } : {}), values: values(row.totals) }
      index += 1
      if (index < rows.length && rows[index]!.depth > row.depth) {
        const inner = build(rows, index)
        // A parent account holds no entries of its own: its amounts are the "Total" line of its group.
        nodes.push({ ...node, kind: 'group', clickable: false, children: inner.nodes })
        index = inner.next
      } else nodes.push(row.id <= 0 ? { ...node, clickable: false } : node)
    }
    return { nodes, next: index }
  }
  return { id: `section:${section.section}`, label: section.label, kind: 'group', values: values(section.totals), clickable: false, children: build(section.rows, 0).nodes }
}

/** Opens the general ledger of the account on the column's dates (the Total column spans every month). */
export function useDrillDown(columns: StatementColumns) {
  const navigate = useNavigate()
  return (row: ReportRow, column: ReportColumn) => {
    if (!/^\d+$/.test(row.id) || row.id === '0' || !column.id.startsWith('c')) return
    const index = Number(column.id.slice(1))
    const period = index >= columns.periods.length ? { from: columns.periods[0]!.from, to: columns.periods.at(-1)!.to } : columns.periods[index]!
    navigate(`/app/reports/general-ledger?account=${row.id}&from=${period.from}&to=${period.to}`)
  }
}
