/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { date, type Workspace } from '@/admin/cms'
import type { ListPage } from '@/features/list/contract'
import type { PostStats, PostSummary } from '@/features/posts/contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Badge } from '@/ui/components/badge'
import { Alert, AlertDescription } from '@/ui/components/alert'

export default function Dashboard() {
  const { categories } = useOutletContext<Workspace>()
  const { data: stats } = useQuery<PostStats>({ queryKey: ['/api/admin/posts/stats'] })
  const { data: recent } = useQuery<ListPage<PostSummary>>({ queryKey: ['/api/admin/posts?size=5'] })
  const posts = recent?.items ?? []
  const total = stats?.total ?? '–'
  return <div className="space-y-8">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-2"><p className="text-xs font-semibold tracking-[0.2em] text-primary">RUANG UNTUK IDEMU</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Selamat datang di ruangmu.</h1><p className="text-muted-foreground">Ringkasan cerita dan ide yang sedang tumbuh.</p></div>
      <Button asChild><Link to="/admin/posts/new">＋ Tulis artikel</Link></Button>
    </div>
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan konten">
      {[['Total artikel', total, 'cerita di ruangmu', '/admin/posts'], ['Sudah terbit', stats?.published ?? '–', 'bisa dibaca siapa saja', '/admin/posts?status=published'], ['Masih draf', stats?.draft ?? '–', 'ide yang sedang tumbuh', '/admin/posts?status=draft'], ['Kategori', categories.length, 'kelompokkan ceritamu', '/admin/categories']].map(([label, count, caption, href]) => <Link className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" to={String(href)} key={label}><Card className="h-full transition-colors hover:bg-accent/50"><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle><span aria-hidden="true" className="text-primary">↗</span></CardHeader><CardContent><p className="text-4xl font-semibold tracking-tight">{count}</p><p className="mt-2 text-xs text-muted-foreground">{caption}</p></CardContent></Card></Link>)}
    </section>
    <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
      <Card className="min-w-0"><CardHeader className="flex-row flex-wrap items-center justify-between gap-3"><CardTitle>Terakhir diperbarui</CardTitle><Button variant="ghost" size="sm" asChild><Link to="/admin/posts">Semua artikel ↗</Link></Button></CardHeader><CardContent>{!recent ? <p className="py-12 text-center text-sm text-muted-foreground" role="status">Memuat…</p> : posts.length ? <ul className="divide-y">{posts.map((post) => <li key={post.id}><Link className="flex items-center justify-between gap-4 rounded-md py-4 transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" to={`/admin/posts/${post.id}/edit`}><div className="min-w-0"><p className="truncate font-medium">{post.title}</p><p className="mt-1 text-xs text-muted-foreground">{date.format(new Date(post.updated_at))}</p></div><Badge variant={post.status === 'published' ? 'default' : 'secondary'}>{post.status === 'published' ? 'Terbit' : 'Draf'}</Badge></Link></li>)}</ul> : <div className="space-y-3 py-12 text-center"><h2 className="text-lg font-semibold">Cerita pertamamu menunggu.</h2><p className="text-sm text-muted-foreground">Mulai dari satu ide kecil.</p><Button asChild><Link to="/admin/posts/new">Tulis artikel pertama</Link></Button></div>}</CardContent></Card>
      <Card className="bg-accent/50"><CardHeader><p className="text-xs font-semibold tracking-[0.2em] text-primary">MULAI DARI SINI</p><CardTitle className="text-2xl leading-tight">Satu ruang, banyak cerita.</CardTitle></CardHeader><CardContent className="space-y-6"><p className="text-sm leading-relaxed text-muted-foreground">Susun artikelmu ke dalam kategori supaya lebih mudah ditemukan dan dikelola.</p><Button variant="outline" asChild><Link to="/admin/categories">Kelola kategori ↗</Link></Button><Alert><AlertDescription>Workspace dilindungi akun. Jangan bagikan password atau sesi login.</AlertDescription></Alert></CardContent></Card>
    </div>
  </div>
}

