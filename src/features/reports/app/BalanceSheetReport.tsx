/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { formatDate, useMoney } from '@/features/ledger/app/ui'
import type { BalanceSheet } from '../contract'
import { sectionRow, statementColumns, StatementControls, useDrillDown, useStatementOptions, valuesOf } from './statement-ui'

/** /app/reports/balance-sheet: Neraca at the end of the period (the start only says what "previous period" means). */
export default function BalanceSheetReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const options = useStatementOptions(report)
  const { data, isPending, error, refetch } = useQuery<BalanceSheet>({ queryKey: [`/api/reports/balance-sheet?${report.query}${options.query}`], placeholderData: (previous) => previous })
  const drill = useDrillDown(data ?? { periods: [{ from: report.period.from, to: report.period.to }], total: false })

  const columns = data ? statementColumns(data, 'balance', data.comparison, false) : []
  const unbalanced = data ? data.difference.some((value) => value !== 0) : false
  const rows: ReportRow[] = data ? (() => {
    const shown = { summary: options.summary, codes: options.codes, percent: false, revenue: [] as number[] }
    const total = (id: string, label: string, totals: number[]): ReportRow => ({ id, label, kind: 'total', values: valuesOf(totals, false, []), clickable: false })
    const section = (value: typeof data.currentAsset, always = false) => always || value.rows.length > 0 || value.totals.some((amount) => amount !== 0) ? [sectionRow(value, shown)] : []
    return [
      ...section(data.currentAsset, true), ...section(data.fixedAsset), ...section(data.otherAsset), total('assets', 'Total Aset', data.totalAssets),
      ...section(data.currentLiability, true), ...section(data.longTermLiability), total('liabilities', 'Total Liabilitas', data.totalLiabilities),
      ...section(data.equity, true),
      total('liabilities-equity', 'Total Liabilitas dan Ekuitas', data.totalLiabilities.map((value, index) => value + data.totalEquity[index]!)),
      { id: 'check', label: 'Selisih: Aset − (Liabilitas + Ekuitas)', kind: 'row', values: valuesOf(data.difference, false, []), clickable: false },
    ]
  })() : []
  const subtitle = `Per ${formatDate(report.period.to)}`

  return <div className="space-y-6">
    <PageHeader title="Neraca" description="Aset, liabilitas, dan ekuitas pada akhir periode. Laba Ditahan dan Laba Tahun Berjalan dihitung dari transaksi. Klik angka untuk melihat buku besar akunnya." />
    <ReportToolbar report={report} title="Neraca" subtitle={subtitle} landscape={data?.comparison === 'monthly'} numeric={(column) => column > 0}
      cells={() => reportCells(columns, rows, (value) => format(value))}>
      <StatementControls options={options} />
    </ReportToolbar>
    {unbalanced && <p className="text-sm text-destructive">Aset tidak sama dengan liabilitas ditambah ekuitas. Hubungi pengembang: ini tidak seharusnya terjadi.</p>}
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat neraca." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={columns} rows={rows} format={(value) => format(value)} onCellClick={drill} empty="Belum ada transaksi." />}
  </div>
}
