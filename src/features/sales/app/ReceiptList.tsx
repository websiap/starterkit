/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Copy, Eye, Pencil, Plus, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange } from '@/ui/period'
import { RowActions } from '@/ui/RowActions'
import { formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { ReceiptSummary } from '../contract'
import { ReceiptDrawer } from './ReceiptDrawer'

const EXTRA = ['from', 'to', 'contact'] as const

/** /app/receipts: sales receipts (sales paid at once) with search and a period; a row opens its drawer (`?view=`). */
export default function ReceiptList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<ReceiptSummary>({ endpoint: '/api/receipts', defaultSort: '-date', extra: EXTRA })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((receipt) => receipt.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const customer = table.extra.contact ? items[0]?.contact_name ?? 'pelanggan ini' : null

  const columns: Column<ReceiptSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (receipt) =>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(receipt.id)}>{receipt.number}</button> },
    { id: 'contact', header: 'Pelanggan', sortable: true, cell: (receipt) => <div className="min-w-0">
      {receipt.contact_name ? <span className="block max-w-56 truncate">{receipt.contact_name}</span> : <span className="text-muted-foreground">Pelanggan umum</span>}
      {receipt.reference && <span className="block max-w-56 truncate text-xs text-muted-foreground">{receipt.reference}</span>}
    </div> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden md:table-cell', cell: (receipt) => <span className="whitespace-nowrap">{formatDate(receipt.date)}</span> },
    { id: 'deposit', header: 'Diterima di', className: 'hidden lg:table-cell', cell: (receipt) => <span className="block max-w-48 truncate text-muted-foreground">{receipt.deposit_account_name}</span> },
    { id: 'total', header: 'Total', sortable: true, className: 'text-right', cell: (receipt) => <span className="tabular-nums">{format(receipt.total)}</span> },
  ]

  const tsv = () => [['Nomor', 'Pelanggan', 'Referensi', 'Tanggal', 'Diterima di', 'Total'],
    ...items.map((receipt) => [receipt.number, receipt.contact_name ?? 'Pelanggan umum', receipt.reference, receipt.date, receipt.deposit_account_name, receipt.total])]

  return <div className="space-y-6">
    <PageHeader title="Kuitansi penjualan" description="Penjualan yang dibayar langsung: uang masuk ke kas atau bank, tanpa piutang."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to={table.extra.contact ? `/app/receipts/new?contact=${table.extra.contact}` : '/app/receipts/new'}><Plus />Kuitansi baru</Link></Button>
      </>} />
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal}
        onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
      {customer && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ contact: '' })}>Pelanggan: {customer}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} rowKey={(receipt) => receipt.id} searchPlaceholder="Cari nomor, pelanggan, referensi…"
      empty="Belum ada kuitansi penjualan. Buat kuitansi pertama untuk penjualan tunai."
      actions={(receipt) => <RowActions label={`Aksi untuk ${receipt.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(receipt.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/receipts/${receipt.id}/edit` },
        { label: 'Duplikat', icon: Copy, to: `/app/receipts/new?from=${receipt.id}` },
      ]} />} />
    <ReceiptDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
