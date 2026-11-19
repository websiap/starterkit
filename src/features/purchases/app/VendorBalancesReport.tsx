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
import type { VendorBalances } from '../contract'

const COLUMNS: ReportColumn[] = [
  { id: 'opening', header: 'Saldo awal', width: '9rem' },
  { id: 'increase', header: <>Tagihan<br />dan tambahan</>, label: 'Tagihan dan tambahan', width: '9rem' },
  { id: 'decrease', header: <>Pembayaran<br />dan pengurang</>, label: 'Pembayaran dan pengurang', width: '9rem' },
  { id: 'closing', header: 'Saldo akhir', width: '9rem' },
]

/** /app/reports/vendor-balances: what we owed each vendor before the period, its movement, and the balance at the end. */
export default function VendorBalancesReport() {
  const navigate = useNavigate()
  const { format } = useMoney()
  const report = useReportPeriod()
  // On a phone only the first amount column is in view: the closing balance goes first.
  const columns = useIsMobile() ? [COLUMNS.at(-1)!, ...COLUMNS.slice(0, -1)] : COLUMNS
  const zero = report.params.get('zero') === '1'
  const { data, isPending, error, refetch } = useQuery<VendorBalances>({ queryKey: [`/api/payables/vendor-balances?${report.query}${zero ? '&zero=1' : ''}`], placeholderData: (previous) => previous })

  const sum = (pick: (row: VendorBalances['rows'][number]) => number) => data?.rows.reduce((total, row) => total + pick(row), 0) ?? 0
  const rows: ReportRow[] = data?.rows.length ? [
    ...data.rows.map((row): ReportRow => ({ id: String(row.contact_id), label: row.name, values: { opening: row.opening, increase: row.increase, decrease: row.decrease, closing: row.closing } })),
    { id: 'total', label: 'Total', kind: 'total', values: { opening: sum((r) => r.opening), increase: sum((r) => r.increase), decrease: sum((r) => r.decrease), closing: sum((r) => r.closing) } },
  ] : []
  const show = (value: number) => value === 0 ? '' : format(value)

  return <div className="space-y-6">
    <PageHeader title="Ringkasan saldo pemasok" description="Utang kepada setiap pemasok: saldo di awal periode, mutasinya, dan saldo di akhir. Klik angka untuk membuka rekening pemasok." />
    <ReportToolbar report={report} title="Ringkasan saldo pemasok" numeric={(column) => column > 0} cells={() => reportCells(columns, rows, show, 'Pemasok')}>
      <div className="flex items-center gap-2">
        <Switch id="vb-zero" checked={zero} onCheckedChange={(on) => report.setParams((current) => { const next = new URLSearchParams(current); if (on) next.set('zero', '1'); else next.delete('zero'); return next }, { replace: true })} />
        <Label htmlFor="vb-zero" className="font-normal">Pemasok tanpa saldo</Label>
      </div>
    </ReportToolbar>
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat ringkasan saldo." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={columns} rows={rows} format={show} labelHeader="Pemasok" empty="Belum ada utang kepada pemasok."
        onCellClick={(row) => { if (/^\d+$/.test(row.id)) navigate(`/app/reports/vendor-statement?contact=${row.id}&${report.query}`) }} />}
  </div>
}
