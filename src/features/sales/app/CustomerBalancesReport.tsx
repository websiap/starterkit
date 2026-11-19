/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { EmptyState, PageHeader } from '@/ui/page'
import { useIsMobile } from '@/ui/use-mobile'
import { ReportTable, reportCells, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { useMoney } from '@/features/ledger/app/ui'
import type { CustomerBalances } from '../contract'

const COLUMNS: ReportColumn[] = [
  { id: 'opening', header: 'Saldo awal', width: '9rem' },
  { id: 'debit', header: <>Penjualan<br />dan tambahan</>, label: 'Penjualan dan tambahan', width: '9rem' },
  { id: 'credit', header: <>Pembayaran<br />dan pengurang</>, label: 'Pembayaran dan pengurang', width: '9rem' },
  { id: 'closing', header: 'Saldo akhir', width: '9rem' },
]

/** /app/reports/customer-balances: each customer's receivable before the period, its movement, and the balance at the end. */
export default function CustomerBalancesReport() {
  const navigate = useNavigate()
  const { format } = useMoney()
  const report = useReportPeriod()
  // On a phone only the first amount column is in view: the closing balance goes first.
  const columns = useIsMobile() ? [COLUMNS.at(-1)!, ...COLUMNS.slice(0, -1)] : COLUMNS
  const zero = report.params.get('zero') === '1'
  const { data, isPending, error, refetch } = useQuery<CustomerBalances>({ queryKey: [`/api/receivables/customer-balances?${report.query}${zero ? '&zero=1' : ''}`], placeholderData: (previous) => previous })

  const sum = (pick: (row: CustomerBalances['rows'][number]) => number) => data?.rows.reduce((total, row) => total + pick(row), 0) ?? 0
  const rows: ReportRow[] = data?.rows.length ? [
    ...data.rows.map((row): ReportRow => ({ id: String(row.contact_id), label: row.name, values: { opening: row.opening, debit: row.debit, credit: row.credit, closing: row.closing } })),
    { id: 'total', label: 'Total', kind: 'total', values: { opening: sum((r) => r.opening), debit: sum((r) => r.debit), credit: sum((r) => r.credit), closing: sum((r) => r.closing) } },
  ] : []
  const show = (value: number) => value === 0 ? '' : format(value)

  return <div className="space-y-6">
    <PageHeader title="Ringkasan saldo pelanggan" description="Piutang setiap pelanggan: saldo di awal periode, mutasinya, dan saldo di akhir. Klik angka untuk membuka rekening pelanggan." />
    <ReportToolbar report={report} title="Ringkasan saldo pelanggan" numeric={(column) => column > 0} cells={() => reportCells(columns, rows, show, 'Pelanggan')}>
      <div className="flex items-center gap-2">
        <Switch id="cb-zero" checked={zero} onCheckedChange={(on) => report.setParams((current) => { const next = new URLSearchParams(current); if (on) next.set('zero', '1'); else next.delete('zero'); return next }, { replace: true })} />
        <Label htmlFor="cb-zero" className="font-normal">Pelanggan tanpa saldo</Label>
      </div>
    </ReportToolbar>
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat ringkasan saldo." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={columns} rows={rows} format={show} labelHeader="Pelanggan" empty="Belum ada piutang pelanggan."
        onCellClick={(row) => { if (/^\d+$/.test(row.id)) navigate(`/app/reports/customer-statement?contact=${row.id}&${report.query}`) }} />}
  </div>
}
