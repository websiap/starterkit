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
import type { BillCounts, BillSummary } from '../contract'
import { BillDrawer } from './BillDrawer'
import { billStatusText } from '../format'
import { BillStatusBadge } from './bill-ui'

const FACET_IDS = ['status', 'due'] as const
const EXTRA = ['from', 'to', 'contact'] as const

/** The tabs: each is a choice of the `status` and `due` filters the server understands. */
const TABS = [
  { id: 'all', label: 'Semua', filters: { status: [], due: [] }, count: (counts: BillCounts) => counts.all },
  { id: 'draft', label: 'Draf', filters: { status: ['draft'], due: [] }, count: (counts: BillCounts) => counts.draft },
  { id: 'open', label: 'Belum dibayar', filters: { status: ['unpaid', 'partial'], due: [] }, count: (counts: BillCounts) => counts.open },
  { id: 'overdue', label: 'Jatuh tempo', filters: { status: [], due: ['overdue'] }, count: (counts: BillCounts) => counts.overdue },
  { id: 'paid', label: 'Lunas', filters: { status: ['paid'], due: [] }, count: (counts: BillCounts) => counts.paid },
] as const

const same = (a: readonly string[] | undefined, b: readonly string[]) => (a ?? []).length === b.length && b.every((value) => (a ?? []).includes(value))

/** /app/bills: bills with status tabs, a period, and search; a row opens its drawer (`?view=`). `?contact=` shows one vendor's. */
export default function BillList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<BillSummary>({ endpoint: '/api/bills', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const counts = useQuery<BillCounts>({ queryKey: ['/api/bills/summary'] }).data
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((bill) => bill.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const tab = TABS.find((candidate) => FACET_IDS.every((id) => same(table.state.filters[id], candidate.filters[id])))?.id ?? 'custom'
  const vendorName = table.extra.contact ? items[0]?.contact_name ?? 'pemasok ini' : null

  const columns: Column<BillSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (bill) => <div>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(bill.id)}>{bill.number}</button>
      <div className="mt-1 md:hidden"><BillStatusBadge bill={bill} /></div>
    </div> },
    { id: 'contact', header: 'Pemasok', sortable: true, cell: (bill) => <div className="min-w-0">
      <span className="block max-w-28 truncate sm:max-w-56">{bill.contact_name}</span>
      {bill.vendor_reference && <span className="block max-w-28 truncate text-xs text-muted-foreground sm:max-w-56">{bill.vendor_reference}</span>}
    </div> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden md:table-cell', cell: (bill) => <span className="whitespace-nowrap">{formatDate(bill.date)}</span> },
    { id: 'due', header: 'Jatuh tempo', sortable: true, className: 'hidden lg:table-cell', cell: (bill) =>
      <span className={`whitespace-nowrap ${bill.overdue ? 'text-destructive' : ''}`}>{formatDate(bill.due_date)}</span> },
    { id: 'total', header: 'Total', sortable: true, className: 'hidden text-right sm:table-cell', cell: (bill) => <span className="tabular-nums">{format(bill.total)}</span> },
    { id: 'balance', header: 'Sisa', sortable: true, className: 'text-right', cell: (bill) => <span className="tabular-nums">{bill.status === 'draft' ? <span className="text-muted-foreground">—</span> : format(bill.balance)}</span> },
    { id: 'payments', header: 'Bayar', sortable: true, className: 'hidden text-right lg:table-cell', cell: (bill) => <span className="tabular-nums">{bill.payment_count}×</span> },
    { id: 'status', header: 'Status', className: 'hidden md:table-cell', cell: (bill) => <BillStatusBadge bill={bill} /> },
  ]

  const tsv = () => [['Nomor', 'Pemasok', 'No. faktur pemasok', 'Tanggal', 'Jatuh tempo', 'Total', 'Jumlah pembayaran', 'Sisa', 'Status'],
    ...items.map((bill) => [bill.number, bill.contact_name, bill.vendor_reference, bill.date, bill.due_date, bill.total, bill.payment_count, bill.status === 'draft' ? '' : bill.balance, billStatusText(bill)])]

  return <div className="space-y-6">
    <PageHeader title="Tagihan pembelian" description="Pembelian secara kredit: menambah utang kepada pemasok sampai dibayar."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to={table.extra.contact ? `/app/bills/new?contact=${table.extra.contact}` : '/app/bills/new'}><Plus />Tagihan baru</Link></Button>
      </>} />
    <div className="grid gap-3 sm:grid-cols-2">
      <StatCard label="Belum dibayar" value={counts ? format(counts.openBalance) : '—'} loading={!counts} hint={counts ? `${counts.open} tagihan` : undefined} />
      <StatCard label="Jatuh tempo" value={counts ? format(counts.overdueBalance) : '—'} loading={!counts} hint={counts ? `${counts.overdue} tagihan` : undefined} className={counts && counts.overdue > 0 ? 'border-destructive/40' : undefined} />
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
      {vendorName && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ contact: '' })}>Pemasok: {vendorName}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} rowKey={(bill) => bill.id} searchPlaceholder="Cari nomor, pemasok, nomor faktur pemasok…"
      empty="Belum ada tagihan pembelian. Catat tagihan pertama dari pemasok Anda."
      actions={(bill) => <RowActions label={`Aksi untuk ${bill.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(bill.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/bills/${bill.id}/edit` },
        { label: 'Duplikat', icon: Copy, to: `/app/bills/new?from=${bill.id}` },
      ]} />} />
    <BillDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
