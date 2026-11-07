/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ExternalLink, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { request, date, type Workspace } from '@/admin/cms'
import type { PostSummary } from '@/features/posts/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'

const FACET_IDS = ['status', 'category']

export default function Posts() {
  const { categories } = useOutletContext<Workspace>()
  const table = useDataTable<PostSummary>({ endpoint: '/api/admin/posts', facets: FACET_IDS, defaultSort: '-updated_at' })
  const [removing, setRemoving] = useState<PostSummary | null>(null)

  const facets: Facet[] = [
    { id: 'status', title: 'Status', options: [{ value: 'published', label: 'Terbit' }, { value: 'draft', label: 'Draf' }] },
    { id: 'category', title: 'Kategori', options: [{ value: 'none', label: 'Tanpa kategori' }, ...categories.map((category) => ({ value: String(category.id), label: category.name }))] },
  ]
  const columns: Column<PostSummary>[] = [
    { id: 'title', header: 'Judul artikel', sortable: true, className: 'max-w-80', cell: (post) => <>
      <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/posts/${post.id}/edit`}>{post.title}</Link>
      <span className="block truncate text-xs text-muted-foreground">/posts/{post.slug}</span>
    </> },
    { id: 'category', header: 'Kategori', cell: (post) => <span className="text-muted-foreground">{categories.find((category) => category.id === post.category_id)?.name ?? 'Tanpa kategori'}</span> },
    { id: 'status', header: 'Status', sortable: true, cell: (post) => <Badge variant={post.status === 'published' ? 'default' : 'secondary'}>{post.status === 'published' ? 'Terbit' : 'Draf'}</Badge> },
    { id: 'updated_at', header: 'Diperbarui', sortable: true, cell: (post) => <span className="text-muted-foreground">{date.format(new Date(post.updated_at))}</span> },
  ]

  async function remove(post: PostSummary) {
    try { await request(`/api/admin/posts/${post.id}`, 'DELETE'); toast.success('Artikel dihapus.'); table.reload() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus artikel.') }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Artikel</h1><p className="text-sm text-muted-foreground">Kelola cerita dan ide yang ingin kamu bagikan.</p></div>
      <Button asChild><Link to="/admin/posts/new"><Plus />Tulis artikel</Link></Button>
    </div>

    <DataTable table={table} columns={columns} facets={facets} rowKey={(post) => post.id} searchPlaceholder="Cari judul atau alamat…" empty="Cerita pertamamu menunggu. Ide kecil pun layak punya tempat."
      actions={(post) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${post.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild><Link to={`/admin/posts/${post.id}/edit`}><Pencil />Edit</Link></DropdownMenuItem>
          {post.status === 'published' && <DropdownMenuItem asChild><a href={`/posts/${post.slug}`} target="_blank" rel="noreferrer"><ExternalLink />Lihat di situs</a></DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(post)}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />

    <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus “{removing?.title}” secara permanen?</AlertDialogTitle>
          <AlertDialogDescription>Artikel yang sudah dihapus tidak bisa dikembalikan.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (removing) void remove(removing) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
