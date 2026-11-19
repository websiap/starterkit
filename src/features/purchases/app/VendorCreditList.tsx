/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Copy, Eye, Pencil, Plus, X } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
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
import type { VendorCreditSummary } from '../contract'
import { VendorCreditDrawer } from './VendorCreditDrawer'

const FACET_IDS = ['status'] as const
const EXTRA = ['from', 'to', 'contact'] as const
const TABS = [
  { id: 'all', label: 'Semua', status: [] },
  { id: 'open', label: 'Ada sisa', status: ['open'] },
  { id: 'closed', label: 'Habis dipakai', status: ['closed'] },
] as const

/** /app/vendor-credits: credit notes with tabs for what has something left, a period, and search; a row opens its drawer (`?view=`). */
export default function VendorCreditList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<VendorCreditSummary>({ endpoint: '/api/vendor-credits', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((note) => note.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null
  const selected = table.state.filters.status ?? []
  const tab = TABS.find((candidate) => candidate.status.length === selected.length && candidate.status.every((value) => selected.includes(value)))?.id ?? 'custom'
  const vendor = table.extra.contact ? items[0]?.contact_name ?? 'pemasok ini' : null

  const columns: Column<VendorCreditSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (note) =>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(note.id)}>{note.number}</button> },
    { id: 'contact', header: 'Pemasok', sortable: true, cell: (note) => <div className="min-w-0">
      <span className="block max-w-28 truncate sm:max-w-56">{note.contact_name}</span>
      {note.reference && <span className="block max-w-28 truncate text-xs text-muted-foreground sm:max-w-56">{note.reference}</span>}
    </div> },
    { id: 'date', header: 'Tanggal', sortable: true, className: 'hidden md:table-cell', cell: (note) => <span className="whitespace-nowrap">{formatDate(note.date)}</span> },
    { id: 'total', header: 'Total', sortable: true, className: 'hidden text-right sm:table-cell', cell: (note) => <span className="tabular-nums">{format(note.total)}</span> },
    { id: 'balance', header: 'Sisa', sortable: true, className: 'text-right', cell: (note) =>
      note.balance > 0 ? <Badge variant="secondary" className="tabular-nums">{format(note.balance)}</Badge> : <span className="text-muted-foreground">—</span> },
  ]

  const tsv = () => [['Nomor', 'Pemasok', 'Referensi', 'Tanggal', 'Total', 'Diterapkan', 'Dikembalikan', 'Sisa'],
    ...items.map((note) => [note.number, note.contact_name, note.reference, note.date, note.total, note.applied_total, note.refunded_total, note.balance])]

  return <div className="space-y-6">
    <PageHeader title="Nota kredit pemasok" description="Mengurangi utang pemasok, misalnya karena retur atau koreksi. Terapkan ke tagihan, atau catat pengembalian dananya."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to={table.extra.contact ? `/app/vendor-credits/new?contact=${table.extra.contact}` : '/app/vendor-credits/new'}><Plus />Nota kredit pemasok baru</Link></Button>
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
      {vendor && <Button variant="secondary" size="sm" onClick={() => table.setExtra({ contact: '' })}>Pemasok: {vendor}<X /></Button>}
    </div>
    <DataTable table={table} columns={columns} rowKey={(note) => note.id} searchPlaceholder="Cari nomor, pemasok, referensi…"
      empty="Belum ada nota kredit pemasok."
      actions={(note) => <RowActions label={`Aksi untuk ${note.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(note.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/vendor-credits/${note.id}/edit` },
        { label: 'Duplikat', icon: Copy, to: `/app/vendor-credits/new?from=${note.id}` },
      ]} />} />
    <VendorCreditDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
