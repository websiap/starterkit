/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { NoteSummary } from '@/features/notes/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { date, request } from '@/ui/shared'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: [{ value: 'draft', label: 'Draf' }, { value: 'published', label: 'Terbit' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)

const columns: Column<NoteSummary>[] = [
  { id: 'title', header: 'Judul', sortable: true, className: 'max-w-80', cell: (note) => <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/app/notes/${note.id}/edit`}>{note.title}</Link> },
  { id: 'status', header: 'Status', sortable: true, cell: (note) => <Badge variant={note.status === 'published' ? 'default' : 'secondary'}>{note.status === 'published' ? 'Terbit' : 'Draf'}</Badge> },
  { id: 'updated_at', header: 'Diperbarui', sortable: true, cell: (note) => <span className="text-muted-foreground">{date.format(new Date(note.updated_at))}</span> },
]

export default function NoteList() {
  const table = useDataTable<NoteSummary>({ endpoint: '/api/notes', facets: FACET_IDS, defaultSort: '-updated_at' })
  const [removing, setRemoving] = useState<NoteSummary | null>(null)

  async function remove(note: NoteSummary) {
    await request(`/api/notes/${note.id}`, 'DELETE')
    toast.success('Catatan dihapus.')
  }

  return <div className="space-y-6">
    <PageHeader title="Catatan saya" description="Hanya Anda yang melihat catatan ini. Catatan terbit dapat dibaca siapa saja lewat tautannya."
      actions={<Button asChild><Link to="/app/notes/new"><Plus />Catatan baru</Link></Button>} />

    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(note) => note.id} searchPlaceholder="Cari judul…" empty="Belum ada catatan. Mulai dari satu ide kecil."
      actions={(note) => <RowActions label={`Aksi untuk ${note.title}`}
        actions={[
          { label: 'Edit', icon: Pencil, to: `/app/notes/${note.id}/edit` },
          { label: 'Lihat di situs', icon: ExternalLink, to: `/notes/${note.id}`, external: true, hidden: note.status !== 'published' },
        ]}
        danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(note) }]} />} />

    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.title ?? ''}” secara permanen?`} description="Catatan yang sudah dihapus tidak bisa dikembalikan."
      onConfirm={() => removing && remove(removing)} />
  </div>
}
