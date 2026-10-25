/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { request, date, type Workspace } from '@/admin/shared'
import type { Page } from '@/features/pages/contract'
import { pageTree } from './tree'
import { Button } from '@/admin/components/ui/button'
import { Card } from '@/admin/components/ui/card'
import { Badge } from '@/admin/components/ui/badge'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table'

export default function Pages() {
  const { pages, refresh } = useOutletContext<Workspace>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  async function remove(page: Page) {
    if (busy || !window.confirm(`Hapus “${page.title}” secara permanen? Halaman yang memiliki anak tidak dapat dihapus.`)) return
    setBusy(true); setError(''); setNotice('')
    try { await request(`/api/pages/${page.id}`, 'DELETE'); await refresh(); setNotice('Halaman berhasil dihapus.') }
    catch (error) { setError(error instanceof Error ? error.message : 'Gagal menghapus halaman.') }
    finally { setBusy(false) }
  }
  return <div className="space-y-8">
    <div className="flex flex-wrap items-center justify-between gap-5"><div><h1 className="text-3xl font-semibold tracking-tight">Semua halaman.</h1><p className="mt-2 text-muted-foreground">Kelola halaman dan susunan induk–anak.</p></div><Button asChild><Link to="/admin/pages/new">Buat halaman</Link></Button></div>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}{notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <Card className="overflow-hidden py-0" aria-label="Daftar halaman">
      {!pages.length ? <div className="space-y-4 p-12 text-center"><p>Belum ada halaman.</p><Button asChild><Link to="/admin/pages/new">Buat halaman pertama</Link></Button></div> : <Table><TableHeader><TableRow><TableHead scope="col">HALAMAN</TableHead><TableHead scope="col">STATUS</TableHead><TableHead scope="col">DIPERBARUI</TableHead><TableHead scope="col"><span className="sr-only">Tindakan</span></TableHead></TableRow></TableHeader><TableBody>{pageTree(pages).map(({ page, depth }) => <TableRow key={page.id}>
        <TableCell><div style={{ paddingLeft: depth * 20 }}><Link className="font-medium hover:underline" to={`/admin/pages/${page.id}/edit`}>{depth > 0 && <span aria-hidden="true">↳ </span>}{page.title}</Link><p className="text-xs text-muted-foreground">{page.path}</p></div></TableCell>
        <TableCell><Badge variant={page.status === 'published' ? 'default' : 'secondary'}>{page.status === 'published' ? 'Terbit' : 'Draf'}</Badge>{!page.effective_published && <p className="mt-1 text-xs text-muted-foreground">Tidak tampil di situs{page.status === 'published' ? ' — induk belum terbit' : ''}</p>}</TableCell>
        <TableCell>{date.format(new Date(page.updated_at))}</TableCell><TableCell><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" asChild><Link to={`/admin/pages/${page.id}/edit`} aria-label={`Sunting ${page.title}`}>Sunting</Link></Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => remove(page)} aria-label={`Hapus ${page.title}`}>Hapus</Button></div></TableCell>
      </TableRow>)}</TableBody></Table>}
    </Card>
  </div>
}
