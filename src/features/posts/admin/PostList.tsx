/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext, useNavigate } from 'react-router-dom'
import { request, date, type Workspace } from '@/admin/shared'
import type { Post } from '@/features/posts/contract'
import { Button } from '@/admin/components/ui/button'
import { Card } from '@/admin/components/ui/card'
import { Input } from '@/admin/components/ui/input'
import { Badge } from '@/admin/components/ui/badge'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/components/ui/table'

export default function Posts() {
  const { posts, categories, refresh } = useOutletContext<Workspace>()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const status = new URLSearchParams(window.location.search).get('status') || 'all'
  const visible = posts.filter((post) => (status === 'all' || post.status === status) && (category === 'all' || String(post.category_id) === category) && `${post.title} ${post.slug}`.toLocaleLowerCase('id').includes(query.toLocaleLowerCase('id')))

  async function remove(post: Post) {
    if (busy || !window.confirm(`Hapus “${post.title}” secara permanen?`)) return
    setBusy(true); setError(''); setNotice('')
    try { await request(`/api/posts/${post.id}`, 'DELETE'); await refresh(); setNotice('Artikel berhasil dihapus.') }
    catch (error) { setError(error instanceof Error ? error.message : 'Gagal menghapus artikel.') }
    finally { setBusy(false) }
  }
  return <div className="space-y-8">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between"><div className="space-y-2"><p className="text-xs font-semibold tracking-[0.2em] text-primary">CATATAN & CERITA</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Semua artikel.</h1><p className="text-muted-foreground">Kelola cerita dan ide yang ingin kamu bagikan.</p></div><Button asChild><Link to="/admin/posts/new">＋ Tulis artikel</Link></Button></div>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}{notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <Card className="gap-0 overflow-hidden py-0" aria-label="Daftar artikel">
      <div className="flex flex-col gap-4 border-b p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Filter status">{[['all', 'Semua'], ['published', 'Terbit'], ['draft', 'Draf']].map(([value, label]) => <Button key={value} size="sm" variant={status === value ? 'default' : 'ghost'} aria-pressed={status === value} onClick={() => navigate(value === 'all' ? '/admin/posts' : `?status=${value}`)}>{label}</Button>)}</div>
        <div className="flex flex-col gap-3 sm:flex-row"><select className="h-9 min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" aria-label="Filter kategori" value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">Semua kategori</option><option value="null">Tanpa kategori</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><Input className="sm:w-56" aria-label="Cari artikel" placeholder="Cari artikel…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      </div>
      {!visible.length ? <div className="space-y-3 px-6 py-16 text-center"><div className="text-3xl text-primary" aria-hidden="true">✎</div><h2 className="text-lg font-semibold">{posts.length ? 'Tidak ada artikel yang cocok.' : 'Cerita pertamamu menunggu.'}</h2><p className="text-sm text-muted-foreground">{posts.length ? 'Coba kata kunci atau filter yang berbeda.' : 'Ide kecil pun layak punya tempat.'}</p>{!posts.length && <Button asChild><Link to="/admin/posts/new">Tulis artikel pertama</Link></Button>}</div> : <Table><TableHeader><TableRow><TableHead className="pl-5" scope="col">JUDUL ARTIKEL</TableHead><TableHead scope="col">KATEGORI</TableHead><TableHead scope="col">STATUS</TableHead><TableHead scope="col">DIPERBARUI</TableHead><TableHead scope="col"><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader><TableBody>{visible.map((post) => <TableRow key={post.id}><TableCell className="max-w-80 py-5 pl-5"><Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/posts/${post.id}/edit`}>{post.title}</Link><span className="mt-1 block truncate text-xs text-muted-foreground">/posts/{post.slug}</span></TableCell><TableCell className="text-muted-foreground">{categories.find((item) => item.id === post.category_id)?.name || 'Tanpa kategori'}</TableCell><TableCell><Badge variant={post.status === 'published' ? 'default' : 'secondary'}>{post.status === 'published' ? 'Terbit' : 'Draf'}</Badge></TableCell><TableCell className="text-xs text-muted-foreground">{date.format(new Date(post.updated_at))}</TableCell><TableCell><div className="flex items-center justify-end gap-1"><Button variant="ghost" size="sm" asChild><Link aria-label={`Edit ${post.title}`} to={`/admin/posts/${post.id}/edit`}>Edit ↗</Link></Button><Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={() => remove(post)} aria-label={`Hapus ${post.title}`}>Hapus</Button></div></TableCell></TableRow>)}</TableBody></Table>}
      <div className="flex flex-col gap-2 border-t px-5 py-4 text-xs text-muted-foreground sm:flex-row sm:justify-between"><span>{visible.length} dari {posts.length} artikel</span><span>Ruang untuk hal-hal yang berarti.</span></div>
    </Card>
  </div>
}

