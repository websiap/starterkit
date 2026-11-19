/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Copy, Eye, Pencil, Plus, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange } from '@/ui/period'
import { RowActions } from '@/ui/RowActions'
import type { JournalSummary } from '../contract'
import { JournalDrawer, JournalStatus } from './JournalDrawer'
import { formatDate, useBooksState, useMoney } from './ui'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: [{ value: 'posted', label: 'Diposting' }, { value: 'draft', label: 'Draf' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)
const EXTRA = ['from', 'to'] as const

/** /app/journals: manual journals with search, status and period filters; a row opens its drawer (`?view=`). */
export default function JournalList() {
  const { format } = useMoney()
  const { data: books } = useBooksState()
  const table = useDataTable<JournalSummary>({ endpoint: '/api/ledger/journals', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((journal) => journal.id === viewId)
  const today = books?.today ?? new Date().toISOString().slice(0, 10)
  const fiscal = books?.books?.fiscal_start_month ?? 1
  const period = table.extra.from && table.extra.to ? { from: table.extra.from, to: table.extra.to } : null

  const columns: Column<JournalSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (journal) =>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(journal.id)}>{journal.number}</button> },
    { id: 'date', header: 'Tanggal', sortable: true, cell: (journal) => <span className="whitespace-nowrap">{formatDate(journal.date)}</span> },
    { id: 'reference', header: 'Referensi', cell: (journal) => journal.reference || <span className="text-muted-foreground">—</span> },
    { id: 'memo', header: 'Keterangan', className: 'max-w-72', cell: (journal) => <span className="block truncate text-muted-foreground">{journal.memo}</span> },
    { id: 'total', header: 'Total', sortable: true, className: 'text-right', cell: (journal) => <span className="tabular-nums">{format(journal.total)}</span> },
    { id: 'status', header: 'Status', cell: (journal) => <JournalStatus status={journal.status} /> },
  ]

  const tsv = () => [['Nomor', 'Tanggal', 'Referensi', 'Keterangan', 'Total', 'Status'],
    ...items.map((journal) => [journal.number, journal.date, journal.reference, journal.memo, journal.total, journal.status === 'posted' ? 'Diposting' : 'Draf'])]

  return <div className="space-y-6">
    <PageHeader title="Jurnal umum" description="Transaksi yang dicatat langsung ke akun: penyesuaian, koreksi, penyusutan, dan sejenisnya."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to="/app/journals/new"><Plus />Jurnal baru</Link></Button>
      </>} />
    <div className="flex flex-wrap items-center gap-2">
      <PeriodPicker value={period ?? presetRange('this_month', today, fiscal)} today={today} fiscalStartMonth={fiscal}
        onChange={(range) => table.setExtra({ from: range.from, to: range.to })} />
      {period ? <Button variant="ghost" size="sm" onClick={() => table.setExtra({ from: '', to: '' })}><X />Semua tanggal</Button>
        : <span className="text-sm text-muted-foreground">Semua tanggal</span>}
    </div>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(journal) => journal.id} searchPlaceholder="Cari nomor, referensi, keterangan…"
      empty="Belum ada jurnal umum. Buat jurnal pertama untuk penyesuaian atau koreksi."
      actions={(journal) => <RowActions label={`Aksi untuk ${journal.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(journal.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/journals/${journal.id}/edit` },
        { label: 'Duplikat', icon: Copy, to: `/app/journals/new?from=${journal.id}` },
      ]} />} />
    <JournalDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}
