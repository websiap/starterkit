/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { NoteSummary } from '@/features/notes/contract'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatusBadge, type StatusMap } from '@/ui/StatusBadge'
import { RowActions } from '@/ui/RowActions'
import { date, request } from '@/ui/shared'
import { t } from '@/locale'

const FACETS: Facet[] = [{ id: 'status', title: t('Status'), options: [{ value: 'draft', label: t('Draf') }, { value: 'published', label: t('Terbit') }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)
const NOTE_STATUS_MAP: StatusMap<NoteSummary['status']> = {
  draft: { label: t('Draf'), tone: 'neutral' },
  published: { label: t('Terbit'), tone: 'success' },
}

const columns: Column<NoteSummary>[] = [
  { id: 'title', header: t('Judul'), sortable: true, className: 'max-w-80', cell: (note) => <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/app/notes/${note.id}/edit`}>{note.title}</Link> },
  { id: 'status', header: t('Status'), sortable: true, cell: (note) => <StatusBadge status={note.status} map={NOTE_STATUS_MAP} /> },
  { id: 'updated_at', header: t('Diperbarui'), sortable: true, cell: (note) => <span className="text-muted-foreground">{date.format(new Date(note.updated_at))}</span> },
]

export default function NoteList() {
  const table = useDataTable<NoteSummary>({ endpoint: '/api/notes', facets: FACET_IDS, defaultSort: '-updated_at' })
  const [removing, setRemoving] = useState<NoteSummary | null>(null)

  async function remove(note: NoteSummary) {
    await request(`/api/notes/${note.id}`, 'DELETE')
    toast.success(t('Catatan dihapus.'))
  }

  return <div className="space-y-6">
    <PageHeader title={t('Catatan saya')} description={t('Hanya Anda yang melihat catatan ini. Catatan terbit dapat dibaca siapa saja lewat tautannya.')}
      actions={<Button asChild><Link to="/app/notes/new"><Plus />{t('Catatan baru')}</Link></Button>} />

    <DataTable table={table} columns={columns} facets={FACETS} mobileCards rowKey={(note) => note.id} searchPlaceholder={t('Cari judul…')} empty={t('Belum ada catatan. Mulai dari satu ide kecil.')}
      emptyState={<EmptyState icon={FileText} title={t('Belum ada catatan.')} description={t('Mulai dari satu ide kecil.')} action={<Button asChild><Link to="/app/notes/new"><Plus />{t('Catatan baru')}</Link></Button>} />}
      actions={(note) => <RowActions label={t('Aksi untuk {title}', { title: note.title })}
        actions={[
          { label: t('Edit'), icon: Pencil, to: `/app/notes/${note.id}/edit` },
          { label: t('Lihat di situs'), icon: ExternalLink, to: `/notes/${note.id}`, external: true, hidden: note.status !== 'published' },
        ]}
        danger={[{ label: t('Hapus'), icon: Trash2, onSelect: () => setRemoving(note) }]} />} />

    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel={t('Hapus')}
      title={t('Hapus “{title}” secara permanen?', { title: removing?.title ?? '' })} description={t('Catatan yang sudah dihapus tidak bisa dikembalikan.')}
      onConfirm={() => removing && remove(removing)} />
  </div>
}
