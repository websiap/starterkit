/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Eye, Pencil, Plus, X } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange } from '@/ui/period'
import { RowActions } from '@/ui/RowActions'
import { formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { PaymentSummary } from '../contract'
import { PaymentDrawer } from './PaymentDrawer'

const FACETS: Facet[] = [{ id: 'credit', title: 'Kredit', options: [{ value: 'open', label: 'Ada kredit tersisa' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)
const EXTRA = ['from', 'to', 'contact'] as const

/** /app/payments: payments received with search, period, and a filter for the ones with credit left; a row opens its drawer (`?view=`). */
export default function PaymentList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<PaymentSummary>({ endpoint: '/api/payments', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((payment) => payment.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const customer = table.extra.contact ? items[0]?.contact_name ?? 'pelanggan ini' : null

  const columns: Column<PaymentSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (payment) =>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(payment.id)}>{payment.number}</button> },
    { id: 'contact', header: 'Pelanggan', sortable: true, cell: (payment) => <div className="min-w-0">
      <span className="block max-w-56 truncate">{payment.contact_name}</span>
      {payment.reference && <span className="block max-w-56 truncate text-xs text-muted-foreground">{payment.reference}</span>}
    </div> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden md:table-cell', cell: (payment) => <span className="whitespace-nowrap">{formatDate(payment.date)}</span> },
    { id: 'deposit', header: 'Diterima di', className: 'hidden lg:table-cell', cell: (payment) => <span className="block max-w-48 truncate text-muted-foreground">{payment.deposit_account_name}</span> },
    { id: 'amount', header: 'Jumlah', sortable: true, className: 'text-right', cell: (payment) => <span className="tabular-nums">{format(payment.amount)}</span> },
    { id: 'unapplied', header: 'Kredit', sortable: true, className: 'text-right', cell: (payment) =>
      payment.unapplied > 0 ? <Badge variant="secondary" className="tabular-nums">{format(payment.unapplied)}</Badge> : <span className="text-muted-foreground">—</span> },
  ]

  const tsv = () => [['Nomor', 'Pelanggan', 'Referensi', 'Tanggal', 'Diterima di', 'Jumlah', 'Kredit'],
    ...items.map((payment) => [payment.number, payment.contact_name, payment.reference, payment.date, payment.deposit_account_name, payment.amount, payment.unapplied])]

  return <div className="space-y-6">
    <PageHeader title="Pembayaran diterima" description="Uang yang diterima dari pelanggan, dialokasikan ke faktur. Yang belum dialokasikan jadi kredit pelanggan."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to={table.extra.contact ? `/app/payments/new?contact=${table.extra.contact}` : '/app/payments/new'}><Plus />Pembayaran baru</Link></Button>
      </>} />
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal}
        onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
      {customer && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ contact: '' })}>Pelanggan: {customer}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(payment) => payment.id} searchPlaceholder="Cari nomor, pelanggan, referensi…"
      empty="Belum ada pembayaran diterima."
      actions={(payment) => <RowActions label={`Aksi untuk ${payment.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(payment.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/payments/${payment.id}/edit` },
      ]} />} />
    <PaymentDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
