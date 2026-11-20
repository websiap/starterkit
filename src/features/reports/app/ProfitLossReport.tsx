/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { useMoney } from '@/features/ledger/app/ui'
import type { ProfitLoss } from '../contract'
import { formatPercent, sectionRow, statementColumns, StatementControls, useDrillDown, useStatementOptions, valuesOf } from './statement-ui'

/** /app/reports/profit-loss: Laba rugi of a period, with comparison columns; amounts open the general ledger. */
export default function ProfitLossReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const options = useStatementOptions(report)
  const { data, isPending, error, refetch } = useQuery<ProfitLoss>({ queryKey: [`/api/reports/profit-loss?${report.query}${options.query}`], placeholderData: (previous) => previous })
  const drill = useDrillDown(data ?? { periods: [{ from: report.period.from, to: report.period.to }], total: false })

  const percent = options.percent
  const columns = data ? statementColumns(data, 'flow', data.comparison, percent) : []
  const rows: ReportRow[] = data ? (() => {
    const shown = { summary: options.summary, codes: options.codes, percent, revenue: data.income.totals }
    const line = (id: string, label: string, totals: number[]): ReportRow => ({ id, label, kind: 'total', values: valuesOf(totals, percent, data.income.totals), clickable: false })
    // The sections that are usually empty only appear when they have something to show.
    const section = (value: typeof data.income, always = false) => always || value.rows.length > 0 || value.totals.some((total) => total !== 0) ? [sectionRow(value, shown)] : []
    return [
      ...section(data.income, true), ...section(data.costOfSales), line('gross', 'Laba Kotor', data.grossProfit),
      ...section(data.expense, true), line('operating', 'Laba Operasional', data.operatingProfit),
      ...section(data.otherIncome), ...section(data.otherExpense), line('net', 'Laba Bersih', data.netProfit),
    ]
  })() : []
  const show = (value: number, column: { id: string }) => column.id.startsWith('p') ? formatPercent(value) : format(value)

  return <div className="space-y-6">
    <PageHeader title="Laba rugi" description="Pendapatan dan beban dalam periode, dasar akrual. Klik angka untuk melihat buku besar akunnya." />
    <ReportToolbar report={report} title="Laba rugi" landscape={data?.comparison === 'monthly'} numeric={(column) => column > 0}
      cells={() => reportCells(columns, rows, show)}>
      <StatementControls options={options} percent />
    </ReportToolbar>
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat laba rugi." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={columns} rows={rows} format={show} onCellClick={drill} empty="Belum ada transaksi." />}
  </div>
}
