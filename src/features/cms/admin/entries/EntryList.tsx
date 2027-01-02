/** @jsxImportSource react */
// The paginated entry list of one content type.
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ContentType } from '@/features/cms/content-types/contract'
import type { EntrySummary } from '@/features/cms/entries/contract'
import Missing from '@/ui/Missing'
import { date, request } from '@/ui/shared'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { StatusBadge, deleteMessage, entryPath } from './shared'
import { useAdvanced } from '../NavSync'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: [
  { value: 'draft', label: 'Draf' }, { value: 'published', label: 'Terbit' }, { value: 'changed', label: 'Ada perubahan' },
] }]

export default function EntryList() {
  const { id = '' } = useParams()
  const { data: type, error } = useQuery<ContentType>({ queryKey: [`/api/admin/types/${id}`] })
  if (error) return <Missing />
  return type ? <Entries key={type.id} type={type} /> : <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
}

function Entries({ type }: { type: ContentType }) {
  const table = useDataTable<EntrySummary>({ endpoint: `/api/admin/types/${type.id}/entries`, facets: ['status'], defaultSort: '-updated_at' })
  const [removing, setRemoving] = useState<EntrySummary | null>(null)
  const { definition } = type
  const advanced = useAdvanced()

  const columns: Column<EntrySummary>[] = [
    { id: 'title', header: definition.fields.find(field => field.name === definition.titleField)?.label ?? 'Judul', sortable: true, className: 'max-w-80', cell: entry => <>
      <Link className="block truncate font-medium hover:text-primary hover:underline" to={entryPath({ type: type.id, id: entry.id })}>{entry.title || `(${definition.label} tanpa judul)`}</Link>
      <span className="block truncate text-xs text-muted-foreground">{entry.slug}{entry.parent !== null && ' · subhalaman'}</span>
    </> },
    { id: 'status', header: 'Status', cell: entry => <StatusBadge status={entry.status} /> },
    { id: 'updated_at', header: 'Diperbarui', sortable: true, cell: entry => <span className="text-muted-foreground">{date.format(new Date(entry.updatedAt))}</span> },
  ]

  async function remove(entry: EntrySummary) {
    try {
      const result = await request<{ cleared: number[] }>(`/api/admin/entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE')
      toast.success(result.cleared.length ? `${definition.label} dihapus. Tautan di ${result.cleared.length} konten lain dikosongkan.` : `${definition.label} dihapus.`)
    } catch (error) { toast.error(deleteMessage(error)) }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        {advanced && <p className="text-xs font-semibold tracking-widest text-muted-foreground"><Link to="/admin/types" className="hover:underline">TIPE KONTEN</Link> / {type.id.toUpperCase()}</p>}
        <h1 className="text-2xl font-semibold tracking-tight">{definition.label}</h1>
        {advanced && <p className="text-sm text-muted-foreground">Skema v{type.schemaVersion} · {definition.fields.length} field{definition.hierarchical && ' · berjenjang'}</p>}
      </div>
      <Button asChild><Link to={`/admin/types/${type.id}/new`}><Plus />{definition.singular ? `Tambah ${definition.singular}` : `${definition.label} baru`}</Link></Button>
    </div>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={entry => entry.id} searchPlaceholder="Cari judul atau alamat halaman…" empty={`Belum ada ${definition.singular ?? definition.label.toLowerCase()}.`}
      actions={entry => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${entry.title ?? entry.slug}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild><Link to={entryPath({ type: type.id, id: entry.id })}><Pencil />Edit</Link></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(entry)}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />
    <AlertDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus “{removing?.title ?? removing?.slug}” beserta riwayatnya?</AlertDialogTitle>
          <AlertDialogDescription>{definition.label} ini dan seluruh riwayatnya hilang permanen. Tautan ke sini dari konten lain dikosongkan bila boleh.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (removing) void remove(removing) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
