/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { NoteSummary } from '@/features/notes/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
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
    try { await request(`/api/notes/${note.id}`, 'DELETE'); toast.success('Catatan dihapus.'); table.reload() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus catatan.') }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Catatan saya</h1><p className="text-sm text-muted-foreground">Hanya Anda yang melihat catatan ini. Catatan terbit dapat dibaca siapa saja lewat tautannya.</p></div>
      <Button asChild><Link to="/app/notes/new"><Plus />Catatan baru</Link></Button>
    </div>

    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(note) => note.id} searchPlaceholder="Cari judul…" empty="Belum ada catatan. Mulai dari satu ide kecil."
      actions={(note) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${note.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild><Link to={`/app/notes/${note.id}/edit`}><Pencil />Edit</Link></DropdownMenuItem>
          {note.status === 'published' && <DropdownMenuItem asChild><a href={`/notes/${note.id}`} target="_blank" rel="noreferrer"><ExternalLink />Lihat di situs</a></DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(note)}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />

    <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus “{removing?.title}” secara permanen?</AlertDialogTitle>
          <AlertDialogDescription>Catatan yang sudah dihapus tidak bisa dikembalikan.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (removing) void remove(removing) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
