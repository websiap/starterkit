/** @jsxImportSource react */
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
import { formatDate, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { EstimateSummary } from '../contract'
import { EstimateDrawer } from './EstimateDrawer'
import { EstimateStatusBadge, estimateStatusText } from './estimate-ui'

const FACET_IDS = ['status'] as const
const EXTRA = ['from', 'to', 'contact'] as const
const TABS = [
  { id: 'all', label: 'Semua', status: [] },
  { id: 'draft', label: 'Draf', status: ['draft'] },
  { id: 'sent', label: 'Terkirim', status: ['sent'] },
  { id: 'accepted', label: 'Diterima', status: ['accepted'] },
  { id: 'rejected', label: 'Ditolak', status: ['rejected'] },
  { id: 'converted', label: 'Dijadikan faktur', status: ['converted'] },
] as const

/** /app/estimates: estimates with status tabs, a period, and search; a row opens its drawer (`?view=`). `?contact=` shows one customer's. */
export default function EstimateList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<EstimateSummary>({ endpoint: '/api/estimates', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((estimate) => estimate.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const selected = table.state.filters.status ?? []
  const tab = TABS.find((candidate) => candidate.status.length === selected.length && candidate.status.every((value) => selected.includes(value)))?.id ?? 'custom'
  const customer = table.extra.contact ? items[0]?.contact_name ?? 'pelanggan ini' : null

  const columns: Column<EstimateSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (estimate) =>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(estimate.id)}>{estimate.number}</button> },
    { id: 'contact', header: 'Pelanggan', sortable: true, cell: (estimate) => <div className="min-w-0">
      <span className="block max-w-56 truncate">{estimate.contact_name}</span>
      {estimate.reference && <span className="block max-w-56 truncate text-xs text-muted-foreground">{estimate.reference}</span>}
    </div> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden md:table-cell', cell: (estimate) => <span className="whitespace-nowrap">{formatDate(estimate.date)}</span> },
    { id: 'expiry', header: 'Berlaku sampai', sortable: true, className: 'hidden lg:table-cell', cell: (estimate) =>
      <span className={`whitespace-nowrap ${estimate.expired ? 'text-destructive' : ''}`}>{formatDate(estimate.expiry_date)}</span> },
    { id: 'total', header: 'Total', sortable: true, className: 'text-right', cell: (estimate) => <span className="tabular-nums">{format(estimate.total)}</span> },
    { id: 'status', header: 'Status', cell: (estimate) => <EstimateStatusBadge estimate={estimate} /> },
  ]

  const tsv = () => [['Nomor', 'Pelanggan', 'Referensi', 'Tanggal', 'Berlaku sampai', 'Total', 'Status'],
    ...items.map((estimate) => [estimate.number, estimate.contact_name, estimate.reference, estimate.date, estimate.expiry_date, estimate.total, estimateStatusText(estimate)])]

  return <div className="space-y-6">
    <PageHeader title="Penawaran" description="Penawaran harga untuk pelanggan. Tidak masuk pembukuan; jadikan faktur setelah disetujui."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to={table.extra.contact ? `/app/estimates/new?contact=${table.extra.contact}` : '/app/estimates/new'}><Plus />Penawaran baru</Link></Button>
      </>} />
    <Tabs value={tab} onValueChange={(id) => table.update({ filters: { ...table.state.filters, status: [...TABS.find((candidate) => candidate.id === id)!.status] } })}>
      <TabsList className="max-w-full justify-start overflow-x-auto">
        {TABS.map((candidate) => <TabsTrigger key={candidate.id} value={candidate.id} className="flex-none">{candidate.label}</TabsTrigger>)}
      </TabsList>
    </Tabs>
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal}
        onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
      {customer && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ contact: '' })}>Pelanggan: {customer}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} rowKey={(estimate) => estimate.id} searchPlaceholder="Cari nomor, pelanggan, referensi…"
      empty="Belum ada penawaran. Buat penawaran pertama untuk pelanggan Anda."
      actions={(estimate) => <RowActions label={`Aksi untuk ${estimate.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(estimate.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/estimates/${estimate.id}/edit`, hidden: estimate.status === 'converted' },
        { label: 'Duplikat', icon: Copy, to: `/app/estimates/new?from=${estimate.id}` },
      ]} />} />
    <EstimateDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
