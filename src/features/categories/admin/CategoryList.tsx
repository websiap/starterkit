/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { request, type Workspace } from '@/admin/shared'
import type { Category } from '@/features/categories/contract'
import { Button } from '@/admin/components/ui/button'
import { Card } from '@/admin/components/ui/card'
import { Input } from '@/admin/components/ui/input'
import { Badge } from '@/admin/components/ui/badge'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table'

export default function Categories() {
  const { categories, refresh } = useOutletContext<Workspace>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const visible = categories.filter((category) => `${category.name} ${category.slug}`.toLocaleLowerCase('id').includes(query.toLocaleLowerCase('id')))
  async function remove(category: Category) {
    if (busy || !window.confirm(`Hapus kategori “${category.name}”? Artikel tetap disimpan, tetapi menjadi tanpa kategori.`)) return
    setBusy(true); setError(''); setNotice('')
    try { await request(`/api/categories/${category.id}`, 'DELETE'); await refresh(); setNotice('Kategori dihapus. Artikel tetap tersimpan.') }
    catch (error) { setError(error instanceof Error ? error.message : 'Gagal menghapus kategori.') }
    finally { setBusy(false) }
  }
  return <div className="space-y-8">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between"><div className="space-y-2"><p className="text-xs font-semibold tracking-[0.2em] text-primary">SUSUN CERITAMU</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Kelola kategori.</h1><p className="text-muted-foreground">Berikan tempat untuk setiap topik yang ingin kamu ceritakan.</p></div><Button asChild><Link to="/admin/categories/new">＋ Tambah kategori</Link></Button></div>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}{notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <Card className="gap-0 overflow-hidden py-0" aria-label="Daftar kategori">
      <div className="flex flex-col gap-4 border-b p-5 sm:flex-row sm:items-center sm:justify-between"><h2 className="font-semibold">{categories.length} kategori</h2><Input className="sm:w-64" aria-label="Cari kategori" placeholder="Cari kategori…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {visible.length ? <Table><TableHeader><TableRow><TableHead className="pl-5" scope="col">NAMA KATEGORI</TableHead><TableHead scope="col">SLUG</TableHead><TableHead scope="col">ARTIKEL</TableHead><TableHead scope="col"><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader><TableBody>{visible.map((category) => <TableRow key={category.id}><TableCell className="py-5 pl-5"><Link className="font-medium hover:text-primary hover:underline" to={`/admin/categories/${category.id}/edit`}>{category.name}</Link></TableCell><TableCell className="text-muted-foreground">{category.slug}</TableCell><TableCell><Badge variant="secondary">{category.post_count} artikel</Badge></TableCell><TableCell><div className="flex items-center justify-end gap-1"><Button variant="ghost" size="sm" asChild><Link to={`/admin/categories/${category.id}/edit`} aria-label={`Edit kategori ${category.name}`}>Edit ↗</Link></Button><Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={() => remove(category)} aria-label={`Hapus kategori ${category.name}`}>Hapus</Button></div></TableCell></TableRow>)}</TableBody></Table> : <div className="space-y-3 px-6 py-16 text-center"><div className="text-3xl text-primary" aria-hidden="true">▦</div><h2 className="text-lg font-semibold">{categories.length ? 'Kategori tidak ditemukan.' : 'Setiap cerita punya topik.'}</h2><p className="text-sm text-muted-foreground">{categories.length ? 'Coba kata kunci lain.' : 'Buat kategori pertama, lalu gunakan pada artikelmu.'}</p>{!categories.length && <Button asChild><Link to="/admin/categories/new">Tambah kategori pertama</Link></Button>}</div>}
      <div className="flex flex-col gap-2 border-t px-5 py-4 text-xs text-muted-foreground sm:flex-row sm:justify-between"><span>{visible.length} dari {categories.length} kategori</span><span>Menghapus kategori tidak menghapus artikel.</span></div>
    </Card>
  </div>
}

