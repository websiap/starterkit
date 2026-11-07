/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { request, useUnsaved, type Workspace } from '@/admin/cms'
import type { Post, PostInput } from '@/features/posts/contract'
import Missing from '@/ui/Missing'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { Label } from '@/ui/components/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Alert, AlertDescription } from '@/ui/components/alert'

const empty: PostInput = { title: '', slug: '', content: '', status: 'draft', category_id: null }
export default function PostRoute() {
  const { id } = useParams()
  return id ? <EditPost key={id} id={id} /> : <PostEditor key="new" />
}

/** The editor needs the full post (content included), which the paged list does not carry. */
function EditPost({ id }: { id: string }) {
  // The form reads `data` only once, so never show a cached copy that a refetch could not update.
  const { data, error: failure } = useQuery<Post>({ queryKey: [`/api/admin/posts/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  const error = failure?.message
  if (error) return error.includes('tidak ditemukan') || error.includes('tidak valid') ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>
  return data ? <PostEditor key={data.id} selected={data} /> : <p role="status" className="text-sm text-muted-foreground">Memuat artikel…</p>
}

function PostEditor({ selected }: { selected?: Post }) {
  const { categories } = useOutletContext<Workspace>()
  const initial = selected ? { title: selected.title, slug: selected.slug, content: selected.content, status: selected.status, category_id: selected.category_id } : empty
  const [form, setForm] = useState<PostInput>(initial)
  const [baseline, setBaseline] = useState<PostInput>(initial)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const bypass = useUnsaved(dirty, busy)
  const navigate = useNavigate()

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const data = await request<Post>(selected ? `/api/admin/posts/${selected.id}` : '/api/admin/posts', selected ? 'PUT' : 'POST', form)
      const saved = { title: data.title, slug: data.slug, content: data.content, status: data.status, category_id: data.category_id }
      setForm(saved); setBaseline(saved)
      if (!selected) { bypass.current = true; await navigate(`/admin/posts/${data.id}/edit`, { replace: true }) }
      else setNotice(data.status === 'published' ? 'Artikel tersimpan dan terbit di situs.' : 'Draf tersimpan. Belum tampil di situs publik.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal menyimpan artikel.') }
    finally { setBusy(false) }
  }
  return <>
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">ARTIKEL / {selected ? 'EDIT' : 'BARU'}</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{selected ? 'Sunting cerita.' : 'Mulai cerita baru.'}</h1><p className="mt-2 text-sm text-muted-foreground">Susun kata, bagikan sudut pandangmu.</p></div><Button variant="ghost" asChild><Link to="/admin/posts">← Semua artikel</Link></Button></div>
    {error && <Alert variant="destructive" className="mb-6"><AlertDescription>{error}</AlertDescription></Alert>}{notice && <Alert className="mb-6" role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <form className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_280px]" onSubmit={save}><Card className="min-w-0"><CardContent className="space-y-6"><div className="space-y-2"><Label htmlFor="title">Judul artikel</Label><Input autoFocus id="title" className="h-12 text-lg md:text-xl" placeholder="Sebuah judul yang berarti…" required maxLength={200} value={form.title} disabled={busy} onChange={(event) => {
      const title = event.target.value
      setForm((current) => {
        const [previousSlug, nextSlug] = [current.title, title].map((value) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160).replace(/-$/g, ''))
        return { ...current, title, slug: !selected && (!current.slug || current.slug === previousSlug) ? nextSlug : current.slug }
      })
    }} /></div><div className="space-y-2"><div className="flex items-center justify-between gap-3"><Label htmlFor="content">Isi cerita</Label><span className="text-xs text-muted-foreground">Teks biasa</span></div><Textarea id="content" className="min-h-[420px] resize-y leading-relaxed" required maxLength={100000} placeholder="Setiap cerita dimulai dari sini. Tuliskan idemu…" value={form.content} disabled={busy} onChange={(event) => setForm({ ...form, content: event.target.value })} /><div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"><span>Paragraf dan baris baru dipertahankan.</span><span>{form.content.length.toLocaleString('id-ID')} / 100.000 karakter</span></div></div></CardContent></Card>
      <aside><Card><CardHeader><CardTitle>Pengaturan artikel</CardTitle></CardHeader><CardContent className="space-y-6">
        <div className="space-y-2"><Label htmlFor="slug">Alamat artikel</Label><span className="block text-xs text-muted-foreground">/posts/</span><Input id="slug" required maxLength={160} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} disabled={busy} onChange={(event) => setForm({ ...form, slug: event.target.value })} /><p className="text-xs text-muted-foreground">Huruf kecil, angka, dan tanda hubung.</p></div>
        <div className="space-y-2"><Label htmlFor="category">Kategori</Label><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50" id="category" value={form.category_id ?? ''} disabled={busy} onChange={(event) => setForm({ ...form, category_id: event.target.value ? Number(event.target.value) : null })}><option value="">Tanpa kategori</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><Link className="text-xs text-primary underline-offset-4 hover:underline" to="/admin/categories">Kelola kategori ↗</Link></div>
        <div className="space-y-2"><Label htmlFor="status">Status publikasi</Label><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50" id="status" value={form.status} disabled={busy} onChange={(event) => setForm({ ...form, status: event.target.value as PostInput['status'] })}><option value="draft">Draf — hanya di admin</option><option value="published">Terbit — tampil di situs</option></select><p className="text-xs text-muted-foreground">{form.status === 'draft' ? 'Simpan dulu, terbitkan saat kamu siap.' : 'Artikel tampil di situs setelah disimpan.'}</p></div>
        <div className="space-y-3"><Button className="w-full" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan artikel'} ↗</Button><Button className="w-full" variant="outline" asChild><Link to="/admin/posts">Kembali ke artikel</Link></Button>{dirty && <p className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</p>}{selected?.status === 'published' && <Button className="w-full" variant="ghost" asChild><a target="_blank" rel="noreferrer" href={`/posts/${selected.slug}`}>Lihat artikel terbit ↗</a></Button>}</div>
      </CardContent></Card></aside>
    </form>
  </>
}

