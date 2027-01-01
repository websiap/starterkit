/** @jsxImportSource react */
// PO List (`/admin/po/list`): the periods, their schedule, groups, and phase.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardList, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatNumber } from '@/features/shopkit/format'
import { poPhase, PO_PHASE_LABELS, type PoPhase, type PoSummary } from '@/features/shopkit/po'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { allowed } from '../access-client'
import { PO_LINKS, SectionNav } from './SectionNav'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const VARIANTS: Partial<Record<PoPhase, 'default' | 'secondary'>> = { open: 'default', payment: 'default', scheduled: 'secondary', closed: 'secondary' }

export const PoBadge = ({ phase }: { phase: PoPhase }) => <Badge variant={VARIANTS[phase] ?? 'outline'}>{PO_PHASE_LABELS[phase]}</Badge>

export default function PoList() {
  const table = useDataTable<PoSummary>({ endpoint: '/api/admin/shopkit/po', facets: [], defaultSort: '-created_at' })
  const [deleting, setDeleting] = useState<PoSummary | null>(null)
  const now = Date.now()
  const columns: Column<PoSummary>[] = [
    { id: 'name', header: 'Periode', sortable: true, className: 'max-w-80', cell: (p) => <div className="min-w-0">
      <Link className="block break-words font-medium hover:text-primary hover:underline sm:truncate" to={`/admin/po/${p.status === 'draft' ? 'edit' : 'detail'}/${p.code}`}>{p.name}</Link>
      <p className="break-words text-xs text-muted-foreground sm:truncate">{p.products} produk{p.visibility === 'store' && ' · tampil di toko'}</p>
    </div> },
    { id: 'groups', header: 'Grup', cell: (p) => <span className="text-sm">{p.groups.join(', ') || '–'}</span> },
    { id: 'filled', header: 'Komitmen', className: 'text-right', cell: (p) => <span className="tabular-nums">{formatNumber(p.filled)}</span> },
    { id: 'opens_at', header: 'Pengisian dibuka', sortable: true, cell: (p) => <span className="text-xs text-muted-foreground sm:whitespace-nowrap">
      {p.opensAt === null && p.closesAt === null ? 'Belum diatur' : `${p.opensAt === null ? '…' : date.format(p.opensAt)} – ${p.closesAt === null ? '…' : date.format(p.closesAt)}`}</span> },
    { id: 'status', header: 'Status', cell: (p) => <PoBadge phase={poPhase(p, now)} /> },
  ]
  return <div className="space-y-6">
    <PageHeader title="PO List" description="Reseller mengisi jumlah dulu, lalu membayar menjelang barang siap."
      actions={allowed('po.manage') && <Button asChild><Link to="/admin/po/new"><Plus />Buat Periode</Link></Button>} />
    <SectionNav links={PO_LINKS} label="PO List" />
    <DataTable table={table} columns={columns} rowKey={(p) => p.code} mobileCards searchPlaceholder="Cari nama periode…" empty="Belum ada periode PO."
      actions={(p) => <RowActions label={`Aksi untuk ${p.name}`} actions={[{ label: 'Rekap', icon: ClipboardList, to: `/admin/po/detail/${p.code}`, hidden: p.status === 'draft' }, { label: allowed('po.manage') ? 'Edit' : 'Lihat', icon: Pencil, to: `/admin/po/edit/${p.code}` }]}
        danger={[{ label: 'Hapus', icon: Trash2, hidden: p.status !== 'draft' || !allowed('po.manage'), onSelect: () => setDeleting(p) }]} />} />
    <ConfirmDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null) }} destructive confirmLabel="Hapus"
      title={`Hapus draft ${deleting?.name ?? ''}?`} description="Draft belum terlihat oleh reseller."
      onConfirm={async () => { await request(`/api/admin/shopkit/po/${deleting!.code}`, 'DELETE'); toast.success('Draft dihapus.') }} />
  </div>
}
