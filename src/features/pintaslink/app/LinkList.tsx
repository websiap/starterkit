/** @jsxImportSource react */
import { useState } from 'react'
import { Link as RouterLink, useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, ChartColumn, Copy, CornerDownRight, ExternalLink, Pencil, Plus, Power, PowerOff, QrCode, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Link, LinkState } from '@/features/pintaslink/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { date, request } from '@/ui/shared'
import { LinkFilters } from './LinkFilters'
import { LinkSheet } from './LinkSheet'
import { QrSheet } from './QrSheet'
import { ReadyDialog } from './ReadyDialog'
import { API, copy, STATE_LABELS, useBase, withoutScheme } from './shared'
import { number } from './StatsView'

const FACETS: Facet[] = [{ id: 'state', title: 'Status', options: Object.entries(STATE_LABELS).map(([value, label]) => ({ value, label })) }]
const FACET_IDS = ['state']
const EXTRA = ['tag', 'from', 'to']

export default function LinkList() {
  const table = useDataTable<Link>({ endpoint: `${API}/links`, facets: FACET_IDS, defaultSort: '-created_at', extra: EXTRA })
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<Link | null>(null)
  const [removing, setRemoving] = useState<Link | null>(null)
  const [showing, setShowing] = useState<Link | null>(null)
  const [ready, setReady] = useState<Link | null>(null)
  const base = useBase()
  // `?baru=1` opens the form, for the command palette and the home page.
  const creating = params.get('baru') === '1'
  const setCreating = (open: boolean) => setParams((current) => { const next = new URLSearchParams(current); if (open) next.set('baru', '1'); else next.delete('baru'); return next }, { replace: !open })

  async function setState(link: Link, state: LinkState) {
    try {
      await request(`${API}/links/${link.id}`, 'PATCH', { state })
      toast.success({ active: 'Link diaktifkan.', archived: 'Link diarsipkan. Link tetap bisa dibuka.', off: 'Link dinonaktifkan.' }[state])
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengubah link.') }
  }

  const columns: Column<Link>[] = [
    { id: 'title', header: 'Link', sortable: true, className: 'max-w-[11rem] sm:max-w-md', cell: (link) => <div className="space-y-1">
      <RouterLink to={`/app/links/${link.id}`} className="block truncate font-medium hover:text-primary hover:underline">{link.title}</RouterLink>
      {link.state !== 'active' && <Badge variant="secondary" className="sm:hidden">{STATE_LABELS[link.state]}</Badge>}
      <div className="flex items-center gap-1">
        <span className="truncate text-primary">{withoutScheme(base)}/{link.code}</span>
        <Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label={`Salin link ${link.code}`} onClick={() => void copy(`${base}/${link.code}`)}><Copy /></Button>
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground"><CornerDownRight className="size-3 shrink-0" /><span className="truncate" title={link.destination}>{link.destination}</span></div>
      {link.tags.length > 0 && <div className="flex flex-wrap gap-1 pt-0.5">{link.tags.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}</div>}
    </div> },
    { id: 'state', header: 'Status', className: 'hidden sm:table-cell', cell: (link) => <Badge variant={link.state === 'active' ? 'default' : 'secondary'}>{STATE_LABELS[link.state]}</Badge> },
    { id: 'visits', header: 'Kunjungan', sortable: true, cell: (link) => <div className="whitespace-nowrap tabular-nums">{number.format(link.clicks + link.scans)}{link.scans > 0 && <span className="block text-xs text-muted-foreground">{number.format(link.scans)} scan QR</span>}</div> },
    { id: 'created_at', header: 'Dibuat', sortable: true, className: 'hidden sm:table-cell', cell: (link) => <span className="whitespace-nowrap text-muted-foreground">{date.format(new Date(link.created_at))}</span> },
  ]

  return <div className="space-y-6">
    <PageHeader title="Link" description="Tujuan link bisa diganti kapan saja tanpa mengubah link pendeknya."
      actions={<Button onClick={() => setCreating(true)}><Plus />Link baru</Button>} />
    <LinkFilters extra={table.extra} setExtra={table.setExtra} />
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(link) => link.id} searchPlaceholder="Cari judul, kode, tujuan…"
      empty="Belum ada link di sini. Link yang diarsipkan tampil lewat filter Status."
      actions={(link) => <RowActions label={`Aksi untuk ${link.title}`}
        actions={[
          { label: 'Statistik', icon: ChartColumn, to: `/app/links/${link.id}` },
          { label: 'Edit', icon: Pencil, onSelect: () => setEditing(link) },
          { label: 'QR Code', icon: QrCode, onSelect: () => setShowing(link) },
          { label: 'Buka link', icon: ExternalLink, to: `${base}/${link.code}`, external: true, hidden: link.state === 'off' },
          { label: 'Arsipkan', icon: Archive, onSelect: () => void setState(link, 'archived'), hidden: link.state !== 'active' },
          { label: 'Keluarkan dari arsip', icon: ArchiveRestore, onSelect: () => void setState(link, 'active'), hidden: link.state !== 'archived' },
          { label: 'Nonaktifkan', icon: PowerOff, onSelect: () => void setState(link, 'off'), hidden: link.state === 'off' },
          { label: 'Aktifkan', icon: Power, onSelect: () => void setState(link, 'active'), hidden: link.state !== 'off' },
        ]}
        danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(link) }]} />} />

    {creating && <LinkSheet open onOpenChange={setCreating} onSaved={(link) => { setCreating(false); setReady(link) }} />}
    {editing && <LinkSheet key={editing.id} link={editing} open onOpenChange={(open) => { if (!open) setEditing(null) }} onSaved={() => { setEditing(null); toast.success('Link disimpan.') }} />}
    {showing && <QrSheet key={showing.id} link={showing} onClose={() => setShowing(null)} />}
    <ReadyDialog link={ready} onClose={() => setReady(null)} onQr={() => { setShowing(ready); setReady(null) }} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus permanen"
      title={`Hapus “${removing?.title ?? ''}”?`}
      description="Link dan QR-nya berhenti bekerja, statistiknya ikut terhapus, dan kodenya tidak bisa dipakai lagi. Untuk sekadar merapikan daftar, arsipkan saja."
      onConfirm={async () => { if (!removing) return; await request(`${API}/links/${removing.id}`, 'DELETE'); toast.success('Link dihapus.') }} />
  </div>
}
