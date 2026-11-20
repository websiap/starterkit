/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { useMoney } from '@/features/ledger/app/ui'
import type { AnalysisSide, ContactAnalysis, ItemAnalysis } from '../contract'

const QUANTITY = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 })
/** Quantities are stored in thousandths. */
export const formatQuantity = (thousandths: number) => QUANTITY.format(thousandths / 1000)

const TEXT = {
  sales: { contact: { path: 'sales-by-customer', title: 'Penjualan per pelanggan', who: 'Pelanggan', page: '/app/customers', documents: 'Faktur dan kuitansi' }, item: { path: 'sales-by-item', title: 'Penjualan per barang', amount: 'Penjualan' } },
  purchases: { contact: { path: 'purchases-by-vendor', title: 'Pembelian per pemasok', who: 'Pemasok', page: '/app/vendors', documents: 'Tagihan dan pengeluaran' }, item: { path: 'purchases-by-item', title: 'Pembelian per barang', amount: 'Pembelian' } },
} as const

const NOTE = 'Jumlah sebelum PPN, sesudah diskon dokumen, dikurangi nota kredit, menurut tanggal dokumen. Dokumen draf tidak dihitung.'

/** /app/reports/{sales-by-customer,purchases-by-vendor,sales-by-item,purchases-by-item}: documents added up per contact or per item. */
export default function AnalysisReport({ side, by }: { side: AnalysisSide; by: 'contact' | 'item' }) {
  const { format } = useMoney()
  const report = useReportPeriod()
  const text = TEXT[side][by]
  const { data, isPending, error, refetch } = useQuery<ContactAnalysis | ItemAnalysis>({ queryKey: [`/api/reports/${text.path}?${report.query}`], placeholderData: (previous) => previous })
  const navigate = useNavigate()

  const columns: ReportColumn[] = by === 'contact'
    ? [{ id: 'documents', header: (TEXT[side].contact).documents, label: (TEXT[side].contact).documents, width: '11rem' }, { id: 'amount', header: 'Jumlah', width: '10rem' }]
    : [{ id: 'quantity', header: 'Kuantitas', width: '8rem' }, { id: 'average', header: 'Harga rata-rata', width: '10rem' }, { id: 'amount', header: TEXT[side].item.amount, width: '10rem' }]
  const rows: ReportRow[] = !data ? [] : by === 'contact'
    ? [...(data as ContactAnalysis).rows.map((row): ReportRow => ({ id: row.contactId === null ? 'none' : String(row.contactId), label: row.name, values: { documents: row.documents, amount: row.amount }, clickable: row.contactId !== null })),
      { id: 'total', label: 'Total', kind: 'total', values: { amount: data.total }, clickable: false }]
    : [...(data as ItemAnalysis).rows.map((row): ReportRow => ({
      id: row.itemId === null ? 'none' : String(row.itemId), label: row.name + (row.unit ? ` (${row.unit})` : ''), text: row.name, ...(row.code ? { code: row.code } : {}),
      values: { quantity: row.quantity, average: row.average, amount: row.amount }, clickable: row.itemId !== null })),
    { id: 'total', label: 'Total', kind: 'total', values: { amount: data.total }, clickable: false }]
  const show = (value: number, column: ReportColumn) => column.id === 'quantity' ? formatQuantity(value) : column.id === 'documents' ? String(value) : format(value)
  const open = (row: ReportRow) => { if (/^\d+$/.test(row.id)) navigate(by === 'contact' ? `${(TEXT[side].contact).page}?view=${row.id}` : `/app/items?view=${row.id}`) }

  return <div className="space-y-6">
    <PageHeader title={text.title} description={`${NOTE} Klik angka untuk membuka ${by === 'contact' ? (side === 'sales' ? 'pelanggannya' : 'pemasoknya') : 'barangnya'}.`} />
    <ReportToolbar report={report} title={text.title} numeric={(column) => column > 0} cells={() => reportCells(columns, rows, show, by === 'contact' ? (TEXT[side].contact).who : 'Barang')}> </ReportToolbar>
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat laporan." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={columns} rows={data && data.rows.length ? rows : []} format={show} onCellClick={open} labelHeader={by === 'contact' ? (TEXT[side].contact).who : 'Barang'} empty="Tidak ada transaksi pada periode ini." />}
  </div>
}
