/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Copy, Eye, Pencil, Plus, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange } from '@/ui/period'
import { RowActions } from '@/ui/RowActions'
import { StatCard } from '@/ui/StatCard'
import { formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { InvoiceCounts, InvoiceSummary } from '../contract'
import { InvoiceDrawer } from './InvoiceDrawer'
import { invoiceStatusText } from '../format'
import { InvoiceStatusBadge } from './invoice-ui'

const FACET_IDS = ['status', 'due'] as const
const EXTRA = ['from', 'to', 'contact'] as const

/** The tabs: each is a choice of the `status` and `due` filters the server understands. */
const TABS = [
  { id: 'all', label: 'Semua', filters: { status: [], due: [] }, count: (counts: InvoiceCounts) => counts.all },
  { id: 'draft', label: 'Draf', filters: { status: ['draft'], due: [] }, count: (counts: InvoiceCounts) => counts.draft },
  { id: 'open', label: 'Belum dibayar', filters: { status: ['unpaid', 'partial'], due: [] }, count: (counts: InvoiceCounts) => counts.open },
  { id: 'overdue', label: 'Jatuh tempo', filters: { status: [], due: ['overdue'] }, count: (counts: InvoiceCounts) => counts.overdue },
  { id: 'paid', label: 'Lunas', filters: { status: ['paid'], due: [] }, count: (counts: InvoiceCounts) => counts.paid },
] as const

const same = (a: readonly string[] | undefined, b: readonly string[]) => (a ?? []).length === b.length && b.every((value) => (a ?? []).includes(value))

/** /app/invoices: invoices with status tabs, a period, and search; a row opens its drawer (`?view=`). `?contact=` shows one customer's. */
export default function InvoiceList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<InvoiceSummary>({ endpoint: '/api/invoices', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const counts = useQuery<InvoiceCounts>({ queryKey: ['/api/invoices/summary'] }).data
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((invoice) => invoice.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const tab = TABS.find((candidate) => FACET_IDS.every((id) => same(table.state.filters[id], candidate.filters[id])))?.id ?? 'custom'
  const customer = table.extra.contact ? items[0]?.contact_name ?? 'pelanggan ini' : null

  const columns: Column<InvoiceSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (invoice) => <div>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(invoice.id)}>{invoice.number}</button>
      <div className="mt-1 md:hidden"><InvoiceStatusBadge invoice={invoice} /></div>
    </div> },
    { id: 'contact', header: 'Pelanggan', sortable: true, cell: (invoice) => <div className="min-w-0">
      <span className="block max-w-28 truncate sm:max-w-56">{invoice.contact_name}</span>
      {invoice.reference && <span className="block max-w-28 truncate text-xs text-muted-foreground sm:max-w-56">{invoice.reference}</span>}
    </div> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden md:table-cell', cell: (invoice) => <span className="whitespace-nowrap">{formatDate(invoice.date)}</span> },
    { id: 'due', header: 'Jatuh tempo', sortable: true, className: 'hidden lg:table-cell', cell: (invoice) =>
      <span className={`whitespace-nowrap ${invoice.overdue ? 'text-destructive' : ''}`}>{formatDate(invoice.due_date)}</span> },
    { id: 'total', header: 'Total', sortable: true, className: 'hidden text-right sm:table-cell', cell: (invoice) => <span className="tabular-nums">{format(invoice.total)}</span> },
    { id: 'balance', header: 'Sisa', sortable: true, className: 'text-right', cell: (invoice) => <span className="tabular-nums">{invoice.status === 'draft' ? <span className="text-muted-foreground">—</span> : format(invoice.balance)}</span> },
    { id: 'payments', header: 'Bayar', sortable: true, className: 'hidden text-right lg:table-cell', cell: (invoice) => <span className="tabular-nums">{invoice.payment_count}×</span> },
    { id: 'status', header: 'Status', className: 'hidden md:table-cell', cell: (invoice) => <InvoiceStatusBadge invoice={invoice} /> },
  ]

  const tsv = () => [['Nomor', 'Pelanggan', 'Referensi', 'Tanggal', 'Jatuh tempo', 'Total', 'Jumlah pembayaran', 'Sisa', 'Status'],
    ...items.map((invoice) => [invoice.number, invoice.contact_name, invoice.reference, invoice.date, invoice.due_date, invoice.total, invoice.payment_count, invoice.status === 'draft' ? '' : invoice.balance, invoiceStatusText(invoice)])]

  return <div className="space-y-6">
    <PageHeader title="Faktur penjualan" description="Penjualan secara kredit: menambah piutang pelanggan sampai dibayar."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to={table.extra.contact ? `/app/invoices/new?contact=${table.extra.contact}` : '/app/invoices/new'}><Plus />Faktur baru</Link></Button>
      </>} />
    <div className="grid gap-3 sm:grid-cols-2">
      <StatCard label="Belum dibayar" value={counts ? format(counts.openBalance) : '—'} loading={!counts} hint={counts ? `${counts.open} faktur` : undefined} />
      <StatCard label="Jatuh tempo" value={counts ? format(counts.overdueBalance) : '—'} loading={!counts} hint={counts ? `${counts.overdue} faktur` : undefined} className={counts && counts.overdue > 0 ? 'border-destructive/40' : undefined} />
    </div>
    <Tabs value={tab} onValueChange={(id) => { const { filters } = TABS.find((candidate) => candidate.id === id)!; table.update({ filters: { ...table.state.filters, status: [...filters.status], due: [...filters.due] } }) }}>
      <TabsList className="max-w-full justify-start overflow-x-auto">
        {TABS.map((candidate) => <TabsTrigger key={candidate.id} value={candidate.id} className="flex-none">
          {candidate.label}{counts && <span className="text-xs text-muted-foreground tabular-nums">{candidate.count(counts)}</span>}
        </TabsTrigger>)}
      </TabsList>
    </Tabs>
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal}
        onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
      {customer && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ contact: '' })}>Pelanggan: {customer}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} rowKey={(invoice) => invoice.id} searchPlaceholder="Cari nomor, pelanggan, referensi…"
      empty="Belum ada faktur penjualan. Buat faktur pertama untuk pelanggan Anda."
      actions={(invoice) => <RowActions label={`Aksi untuk ${invoice.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(invoice.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/invoices/${invoice.id}/edit` },
        { label: 'Duplikat', icon: Copy, to: `/app/invoices/new?from=${invoice.id}` },
      ]} />} />
    <InvoiceDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
