/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { useMoney } from '@/features/ledger/app/ui'
import type { CashFlow, CashLine } from '../contract'
import { statementColumns, StatementControls, useDrillDown, useStatementOptions, valuesOf } from './statement-ui'

/** /app/reports/cash-flow: Arus kas (indirect method) of a period; account lines open the general ledger. */
export default function CashFlowReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const options = useStatementOptions(report)
  const compare = options.comparison === 'monthly' ? 'none' : options.comparison
  const { data, isPending, error, refetch } = useQuery<CashFlow>({ queryKey: [`/api/reports/cash-flow?${report.query}&compare=${compare}`], placeholderData: (previous) => previous })
  const drill = useDrillDown(data ?? { periods: [{ from: report.period.from, to: report.period.to }], total: false })

  const columns = data ? statementColumns(data, 'flow', data.comparison, false) : []
  const unbalanced = data ? data.difference.some((value) => value !== 0) : false
  const rows: ReportRow[] = data ? (() => {
    const amounts = (totals: number[]) => valuesOf(totals, false, [])
    const lines = (list: CashLine[]): ReportRow[] => list.map((item) => ({ id: String(item.id), label: item.name, text: `${item.code} ${item.name}`, ...(options.codes ? { code: item.code } : {}), values: amounts(item.totals) }))
    const group = (id: string, label: string, totals: number[], children: ReportRow[]): ReportRow => options.summary
      ? { id, label, kind: 'row', values: amounts(totals), clickable: false }
      : { id, label, kind: 'group', values: amounts(totals), clickable: false, children }
    return [
      group('operating', 'Aktivitas Operasi', data.operatingTotal, [{ id: 'net-profit', label: 'Laba bersih', values: amounts(data.netProfit), clickable: false }, ...lines(data.operating)]),
      group('investing', 'Aktivitas Investasi', data.investingTotal, lines(data.investing)),
      group('financing', 'Aktivitas Pendanaan', data.financingTotal, lines(data.financing)),
      { id: 'net-change', label: 'Kenaikan (penurunan) kas bersih', kind: 'total', values: amounts(data.netChange), clickable: false },
      { id: 'opening', label: 'Kas dan bank awal periode', kind: 'row', values: amounts(data.openingCash), clickable: false },
      { id: 'closing', label: 'Kas dan bank akhir periode', kind: 'total', values: amounts(data.closingCash), clickable: false },
    ]
  })() : []

  return <div className="space-y-6">
    <PageHeader title="Arus kas" description="Metode tidak langsung: laba bersih, lalu perubahan aset dan liabilitas yang menggerakkan kas. Kas adalah akun Kas dan Bank. Klik angka untuk melihat buku besar akunnya." />
    <ReportToolbar report={report} title="Arus kas" numeric={(column) => column > 0} cells={() => reportCells(columns, rows, (value) => format(value))}>
      <StatementControls options={{ ...options, comparison: compare }} monthly={false} zero={false} />
    </ReportToolbar>
    {unbalanced && <p className="text-sm text-destructive">Kas akhir tidak sama dengan saldo kas dan bank. Hubungi pengembang: ini tidak seharusnya terjadi.</p>}
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat arus kas." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={columns} rows={rows} format={(value) => format(value)} onCellClick={drill} labelHeader="Aktivitas" empty="Belum ada transaksi." />}
  </div>
}
