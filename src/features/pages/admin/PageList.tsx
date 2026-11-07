/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { CornerDownRight, ExternalLink, MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { request, date, type Workspace } from '@/admin/cms'
import type { Page } from '@/features/pages/contract'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { pageTree } from './tree'

/** Ids of pages that match `query` by title or path, plus their ancestors so a match keeps its place in the tree. */
function visibleIds(pages: Page[], query: string) {
  const byId = new Map(pages.map((page) => [page.id, page]))
  const ids = new Set<number>()
  for (const page of pages) {
    if (!`${page.title} ${page.path}`.toLocaleLowerCase('id').includes(query)) continue
    for (let current: Page | undefined = page; current && !ids.has(current.id); current = current.parent_id === null ? undefined : byId.get(current.parent_id)) ids.add(current.id)
  }
  return ids
}

/**
 * Pages form a parent–child tree, so the whole tree is loaded once (by the CMS loader) and shown without
 * paging; search only narrows it. Lists that can grow large use DataTable instead.
 */
export default function Pages() {
  const { pages, refresh } = useOutletContext<Workspace>()
  const [query, setQuery] = useState('')
  const [removing, setRemoving] = useState<Page | null>(null)
  const needle = query.trim().toLocaleLowerCase('id')
  const rows = useMemo(() => {
    const tree = pageTree(pages)
    if (!needle) return tree
    const ids = visibleIds(pages, needle)
    return tree.filter(({ page }) => ids.has(page.id))
  }, [pages, needle])

  async function remove(page: Page) {
    try { await request(`/api/admin/pages/${page.id}`, 'DELETE'); toast.success('Halaman dihapus.'); await refresh() }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus halaman.') }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Page</h1><p className="text-sm text-muted-foreground">Kelola halaman dan susunan induk–anak.</p></div>
      <Button asChild><Link to="/admin/pages/new"><Plus />Buat halaman</Link></Button>
    </div>

    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" className="h-9 pl-8" value={query} placeholder="Cari judul atau alamat…" aria-label="Cari halaman" onChange={(event) => setQuery(event.target.value)} />
    </div>

    <div className="rounded-md border">
      <Table aria-label="Daftar halaman">
        <TableHeader><TableRow>
          <TableHead>Halaman</TableHead><TableHead>Status</TableHead><TableHead>Diperbarui</TableHead><TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={4} className="h-24 text-center text-muted-foreground">{pages.length ? 'Tidak ada hasil yang cocok.' : 'Belum ada halaman.'}</TableCell></TableRow>}
          {rows.map(({ page, depth }) => {
            const hasChildren = pages.some((other) => other.parent_id === page.id)
            return <TableRow key={page.id}>
              <TableCell><div style={{ paddingLeft: depth * 20 }}>
                <Link className="flex items-center gap-1 font-medium hover:text-primary hover:underline" to={`/admin/pages/${page.id}/edit`}>{depth > 0 && <CornerDownRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}{page.title}</Link>
                <p className="text-xs text-muted-foreground">{page.path}</p>
              </div></TableCell>
              <TableCell>
                <Badge variant={page.status === 'published' ? 'default' : 'secondary'}>{page.status === 'published' ? 'Terbit' : 'Draf'}</Badge>
                {!page.effective_published && <p className="mt-1 text-xs text-muted-foreground">Tidak tampil di situs{page.status === 'published' ? ' (induk belum terbit)' : ''}</p>}
              </TableCell>
              <TableCell className="text-muted-foreground">{date.format(new Date(page.updated_at))}</TableCell>
              <TableCell className="text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk ${page.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuLabel className="truncate">{page.title}</DropdownMenuLabel>
                    <DropdownMenuItem asChild><Link to={`/admin/pages/${page.id}/edit`}><Pencil />Edit</Link></DropdownMenuItem>
                    {page.effective_published && <DropdownMenuItem asChild><a href={page.path} target="_blank" rel="noreferrer"><ExternalLink />Lihat di situs</a></DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" disabled={hasChildren} onSelect={() => setRemoving(page)}><Trash2 />Hapus</DropdownMenuItem>
                    {hasChildren && <p className="px-2 py-1.5 text-xs text-muted-foreground">Hapus atau pindahkan halaman anaknya dulu.</p>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          })}
        </TableBody>
      </Table>
    </div>
    <p className="text-sm text-muted-foreground" aria-live="polite">{rows.length} dari {pages.length} halaman</p>

    <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus “{removing?.title}” secara permanen?</AlertDialogTitle>
          <AlertDialogDescription>Halaman yang sudah dihapus tidak bisa dikembalikan.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (removing) void remove(removing) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
