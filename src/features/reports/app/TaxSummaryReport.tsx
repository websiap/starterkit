/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useReportPeriod } from '@/features/ledger/app/report-ui'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import type { TaxSummary } from '../contract'

const COLUMNS: ReportColumn[] = [
  { id: 'outputBase', header: <>DPP<br />Keluaran</>, label: 'DPP keluaran', width: '8.5rem' },
  { id: 'outputTax', header: <>PPN<br />Keluaran</>, label: 'PPN keluaran', width: '8.5rem' },
  { id: 'inputBase', header: <>DPP<br />Masukan</>, label: 'DPP masukan', width: '8.5rem' },
  { id: 'inputTax', header: <>PPN<br />Masukan</>, label: 'PPN masukan', width: '8.5rem' },
  { id: 'net', header: <>Kurang (lebih)<br />bayar</>, label: 'Kurang (lebih) bayar', width: '9rem' },
]

/** /app/reports/tax-summary: PPN by rate for the period, with the documents behind it and a check against the ledger. */
export default function TaxSummaryReport() {
  const { format } = useMoney()
  const report = useReportPeriod()
  const navigate = useNavigate()
  const { data, isPending, error, refetch } = useQuery<TaxSummary>({ queryKey: [`/api/reports/tax-summary?${report.query}`], placeholderData: (previous) => previous })

  const rows: ReportRow[] = data ? [
    ...data.rows.map((row): ReportRow => ({
      id: `rate:${row.rate}`, label: row.name, collapsed: true, kind: 'group', clickable: false,
      values: { outputBase: row.outputBase, outputTax: row.outputTax, inputBase: row.inputBase, inputTax: row.inputTax, net: row.net },
      children: data.documents.filter((doc) => doc.rate === row.rate).map((doc): ReportRow => ({
        id: `doc:${doc.source_type}:${doc.source_id}`, label: `${doc.number} · ${formatDate(doc.date)}${doc.party ? ` · ${doc.party}` : ''}`, text: `${doc.number} ${doc.date} ${doc.party}`.trim(),
        values: doc.direction === 'output' ? { outputBase: doc.base, outputTax: doc.tax } : { inputBase: doc.base, inputTax: doc.tax },
      })),
    })),
    { id: 'total', label: 'Total', kind: 'total', values: data.totals, clickable: false },
    { id: 'ledger', label: 'Menurut buku besar (akun PPN, dari dokumen di atas)', kind: 'row', values: { outputTax: data.ledgerOutput, inputTax: data.ledgerInput }, clickable: false },
    { id: 'difference', label: 'Selisih dengan laporan ini', kind: 'row', values: { outputTax: data.differenceOutput, inputTax: data.differenceInput }, clickable: false },
  ] : []
  const unbalanced = data ? data.differenceOutput !== 0 || data.differenceInput !== 0 : false
  const open = (row: ReportRow) => {
    const [kind, type, id] = row.id.split(':')
    if (kind !== 'doc' || !type || !id) return
    const link = sourceLink(type, Number(id)).href
    if (link) navigate(link)
  }

  return <div className="space-y-6">
    <PageHeader title="Ringkasan pajak" description="PPN per tarif menurut tanggal dokumen: DPP dan PPN penjualan (keluaran) dan pembelian (masukan), dikurangi nota kredit. Setoran ke kantor pajak tidak ditampilkan. Buka sebuah tarif untuk melihat dokumennya." />
    <ReportToolbar report={report} title="Ringkasan pajak" landscape numeric={(column) => column > 0} cells={() => reportCells(COLUMNS, rows, (value) => format(value), 'Tarif')} />
    {unbalanced && <p className="text-sm text-destructive">PPN di laporan ini tidak sama dengan akun PPN di buku besar. Hubungi pengembang: ini tidak seharusnya terjadi.</p>}
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat ringkasan pajak." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <ReportTable columns={COLUMNS} rows={data && data.rows.length ? rows : []} format={(value) => format(value)} onCellClick={open} labelHeader="Tarif" empty="Tidak ada transaksi ber-PPN pada periode ini." />}
  </div>
}
