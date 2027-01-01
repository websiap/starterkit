/** @jsxImportSource react */
// Static pages: few, so one table with every page, in menu order.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { PageSummary } from '@/features/blog/pages/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { StateBadge } from './shared'

export default function PageList() {
  const { data, error } = useQuery<PageSummary[]>({ queryKey: ['/api/admin/pages'] })
  const [removing, setRemoving] = useState<PageSummary | null>(null)
  const add = <Button asChild><Link to="/admin/pages/new"><Plus />Buat halaman</Link></Button>

  async function remove(page: PageSummary) {
    await request(`/api/admin/pages/${page.id}`, 'DELETE')
    toast.success('Halaman dihapus.')
  }

  return <div className="space-y-6">
    <PageHeader title="Halaman" description="Halaman tetap seperti Tentang atau Kontak, di alamat /nama-halaman. Halaman dengan urutan menu tampil di menu situs." actions={add} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && !data.length && <EmptyState title="Belum ada halaman." action={add} />}
    {data && data.length > 0 && <>
      <ul role="list" className="divide-y rounded-md border bg-card sm:hidden">
        {data.map((page) => <li key={page.id} className="space-y-2.5 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <Link className="block break-words text-sm font-medium leading-snug hover:text-primary hover:underline" to={`/admin/pages/${page.id}/edit`}>{page.title}</Link>
              <span className="block break-words text-xs text-muted-foreground">/{page.slug}</span>
            </div>
            <div className="-mt-1 -mr-2 shrink-0"><RowActions label={`Aksi untuk ${page.title}`}
              actions={[
                { label: 'Edit', icon: Pencil, to: `/admin/pages/${page.id}/edit` },
                { label: 'Pratinjau', icon: Eye, to: `/pratinjau/halaman/${page.id}`, external: true },
                { label: 'Lihat di situs', icon: ExternalLink, to: `/${page.slug}`, external: true, hidden: page.state !== 'published' },
              ]}
              danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(page) }]} /></div>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
            <StateBadge state={page.state} />
            <span className="tabular-nums">Menu: {page.menu_order ?? '–'}</span>
          </div>
        </li>)}
      </ul>
      <Card className="hidden sm:block"><CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>Judul</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Menu</TableHead><TableHead className="w-10" /></TableRow></TableHeader>
          <TableBody>{data.map((page) => <TableRow key={page.id}>
            <TableCell className="max-w-96">
              <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/pages/${page.id}/edit`}>{page.title}</Link>
              <span className="block truncate text-xs text-muted-foreground">/{page.slug}</span>
            </TableCell>
            <TableCell><StateBadge state={page.state} /></TableCell>
            <TableCell className="text-right tabular-nums text-muted-foreground">{page.menu_order ?? '–'}</TableCell>
            <TableCell><RowActions label={`Aksi untuk ${page.title}`}
              actions={[
                { label: 'Edit', icon: Pencil, to: `/admin/pages/${page.id}/edit` },
                { label: 'Pratinjau', icon: Eye, to: `/pratinjau/halaman/${page.id}`, external: true },
                { label: 'Lihat di situs', icon: ExternalLink, to: `/${page.slug}`, external: true, hidden: page.state !== 'published' },
              ]}
              danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(page) }]} /></TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </CardContent></Card>
    </>}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.title ?? ''}” secara permanen?`} description="Halaman yang sudah dihapus tidak bisa dikembalikan, dan alamatnya akan menampilkan 404."
      onConfirm={() => removing && remove(removing)} />
  </div>
}
