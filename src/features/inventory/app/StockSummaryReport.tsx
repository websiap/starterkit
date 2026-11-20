/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { useMoney } from '@/features/ledger/app/ui'
import { formatQuantity } from '@/features/ledger/document-format'
import type { StockSummary } from '../contract'

const COLUMNS: ReportColumn[] = [
  { id: 'opening_qty', header: <>Awal<br />Jumlah</>, label: 'Awal jumlah', width: '7rem' },
  { id: 'opening_value', header: <>Awal<br />Nilai</>, label: 'Awal nilai', width: '8.5rem' },
  { id: 'in_qty', header: <>Masuk<br />Jumlah</>, label: 'Masuk jumlah', width: '7rem' },
  { id: 'in_value', header: <>Masuk<br />Nilai</>, label: 'Masuk nilai', width: '8.5rem' },
  { id: 'out_qty', header: <>Keluar<br />Jumlah</>, label: 'Keluar jumlah', width: '7rem' },
  { id: 'out_value', header: <>Keluar<br />Nilai</>, label: 'Keluar nilai', width: '8.5rem' },
  { id: 'closing_qty', header: <>Akhir<br />Jumlah</>, label: 'Akhir jumlah', width: '7rem' },
  { id: 'closing_value', header: <>Akhir<br />Nilai</>, label: 'Akhir nilai', width: '8.5rem' },
]

/** /app/reports/stock-summary: per inventory item, the stock before a period, what came in and went out, and the stock after. */
export default function StockSummaryReport() {
  const navigate = useNavigate()
  const { format } = useMoney()
  const report = useReportPeriod()
  const { data, isPending, error, refetch } = useQuery<StockSummary>({ queryKey: [`/api/inventory/reports/summary?${report.query}`], placeholderData: (previous) => previous })

  const sum = (pick: (row: StockSummary['rows'][number]) => number) => (data?.rows ?? []).reduce((total, row) => total + pick(row), 0)
  const rows: ReportRow[] = data && data.rows.length ? [
    ...data.rows.map((row): ReportRow => ({ id: String(row.item_id), label: row.name, code: row.code ?? undefined, text: row.name, values: {
      opening_qty: row.opening_qty, opening_value: row.opening_value, in_qty: row.in_qty, in_value: row.in_value, out_qty: row.out_qty, out_value: row.out_value, closing_qty: row.closing_qty, closing_value: row.closing_value } })),
    { id: 'total', label: 'Total nilai', kind: 'total', values: { opening_value: sum((r) => r.opening_value), in_value: sum((r) => r.in_value), out_value: sum((r) => r.out_value), closing_value: sum((r) => r.closing_value) } },
  ] : []
  const show = (value: number, column: ReportColumn) => column.id.endsWith('_qty') ? formatQuantity(value) : format(value)

  return <div className="space-y-6">
    <PageHeader title="Ringkasan stok" description="Stok awal, yang masuk, yang keluar, dan stok akhir setiap barang dalam periode. Klik angka untuk melihat mutasinya." />
    <ReportToolbar report={report} title="Ringkasan stok" landscape numeric={(column) => column > 0} cells={() => reportCells(COLUMNS, rows, show, 'Barang')} />
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat ringkasan stok." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={COLUMNS} rows={rows} format={show} labelHeader="Barang" empty="Tidak ada stok atau mutasi di periode ini."
        onCellClick={(row) => { if (/^\d+$/.test(row.id)) navigate(`/app/reports/stock-movements?item=${row.id}&${report.query}`) }} />}
  </div>
}
