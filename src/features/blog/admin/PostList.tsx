/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatDateTime, type Category, type PostSummary } from '@/features/blog/contract'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { StateBadge, useTimeZone } from './shared'

const FACET_IDS = ['state', 'category']

export default function PostList() {
  const timeZone = useTimeZone()
  const { data: categories = [] } = useQuery<Category[]>({ queryKey: ['/api/admin/categories'] })
  const table = useDataTable<PostSummary>({ endpoint: '/api/admin/posts', facets: FACET_IDS, defaultSort: '-updated_at' })
  const [removing, setRemoving] = useState<PostSummary | null>(null)

  const facets: Facet[] = [
    { id: 'state', title: 'Status', options: [{ value: 'published', label: 'Terbit' }, { value: 'scheduled', label: 'Terjadwal' }, { value: 'draft', label: 'Draf' }] },
    { id: 'category', title: 'Kategori', options: [{ value: 'none', label: 'Tanpa kategori' }, ...categories.map((category) => ({ value: String(category.id), label: category.name }))] },
  ]
  const columns: Column<PostSummary>[] = [
    { id: 'title', header: 'Judul', sortable: true, className: 'max-w-96', cell: (post) => <>
      <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/posts/${post.id}/edit`}>{post.title}</Link>
      <span className="block truncate text-xs text-muted-foreground">/p/{post.slug}</span>
    </> },
    { id: 'state', header: 'Status', cell: (post) => <StateBadge state={post.state} /> },
    { id: 'category', header: 'Kategori', cell: (post) => <span className="text-muted-foreground">{categories.find((category) => category.id === post.category_id)?.name ?? '–'}</span> },
    { id: 'published_at', header: 'Tanggal terbit', sortable: true, cell: (post) => <span className="text-muted-foreground">{post.published_at ? formatDateTime(post.published_at, timeZone) : '–'}</span> },
  ]

  async function remove(post: PostSummary) {
    await request(`/api/admin/posts/${post.id}`, 'DELETE')
    toast.success('Artikel dihapus.')
  }

  return <div className="space-y-6">
    <PageHeader title="Artikel" description="Semua tulisan: draf, terjadwal, dan yang sudah terbit."
      actions={<Button asChild><Link to="/admin/posts/new"><Plus />Tulis artikel</Link></Button>} />
    <DataTable table={table} columns={columns} facets={facets} rowKey={(post) => post.id} searchPlaceholder="Cari judul…" empty="Belum ada artikel. Tulis yang pertama."
      mobileCards={(post, { actions }) => {
        const category = categories.find((item) => item.id === post.category_id)?.name ?? '–'
        return <div className="space-y-2.5 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Link className="block break-words text-sm font-medium leading-snug hover:text-primary hover:underline" to={`/admin/posts/${post.id}/edit`}>{post.title}</Link>
              <span className="block break-words text-xs text-muted-foreground">/p/{post.slug}</span>
            </div>
            {actions && <div className="-mt-1 -mr-2 shrink-0">{actions}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
            <StateBadge state={post.state} />
            <span>{post.published_at ? formatDateTime(post.published_at, timeZone) : '–'}</span>
          </div>
          <p className="break-words text-xs text-muted-foreground">Kategori: {category}</p>
        </div>
      }}
      actions={(post) => <RowActions label={`Aksi untuk ${post.title}`}
        actions={[
          { label: 'Edit', icon: Pencil, to: `/admin/posts/${post.id}/edit` },
          { label: 'Pratinjau', icon: Eye, to: `/pratinjau/${post.id}`, external: true },
          { label: 'Lihat di situs', icon: ExternalLink, to: `/p/${post.slug}`, external: true, hidden: post.state !== 'published' },
        ]}
        danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(post) }]} />} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.title ?? ''}” secara permanen?`} description="Artikel yang sudah dihapus tidak bisa dikembalikan, dan alamatnya akan menampilkan 404."
      onConfirm={() => removing && remove(removing)} />
  </div>
}
