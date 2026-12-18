/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Markdown } from '@/features/memokit/app/Docs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request, useUnsaved } from '@/ui/shared'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { toast } from 'sonner'
type Doc = { id: number; slug: string; title: string; content: string; space_id: number | null; created_at: string; updated_at: string; memories: { id: number; content: string }[]; redacted?: boolean }
type Space = { id: number; slug: string; title: string }
type Form = Pick<Doc, 'slug' | 'title' | 'content' | 'space_id'>
const ENDPOINT = '/api/memokit/docs'
const empty: Form = { slug: '', title: '', content: '', space_id: null }

export default function DocEditor() {
  const { slug } = useParams()
  const isNew = !slug
  const { data, error } = useQuery<Doc>({ queryKey: [`${ENDPOINT}/${encodeURIComponent(slug ?? '')}`], enabled: !isNew, gcTime: 0, refetchOnWindowFocus: false })
  const { data: spaces } = useQuery<Space[]>({ queryKey: ['/api/memokit/spaces'] })
  if (!isNew && error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!isNew && !data) return <p role="status">Memuat dokumen…</p>
  return <Editor key={data?.slug ?? 'new'} initial={data ? { slug: data.slug, title: data.title, content: data.content, space_id: data.space_id } : empty} doc={data} spaces={spaces ?? []} />
}

function Editor({ initial, doc, spaces }: { initial: Form; doc?: Doc; spaces: Space[] }) {
  const [form, setForm] = useState(initial)
  const [baseline, setBaseline] = useState(initial)
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const dirty = form.title !== baseline.title || form.content !== baseline.content || form.slug !== baseline.slug || form.space_id !== baseline.space_id
  const bypass = useUnsaved(dirty, busy)
  const navigate = useNavigate()
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFailure(''); setNotice('')
    try {
      const result = await request<Doc>(doc ? `${ENDPOINT}/${encodeURIComponent(doc.slug)}` : ENDPOINT, doc ? 'PUT' : 'POST', form)
      const saved = { slug: result.slug, title: result.title, content: result.content, space_id: result.space_id }
      setForm(saved); setBaseline(saved)
      const message = result.redacted ? 'Dokumen tersimpan. Rahasia disamarkan sebelum disimpan.' : 'Dokumen tersimpan.'
      if (doc) setNotice(message)
      else toast.success(message)
      if (!doc) { bypass.current = true; await navigate(`/app/docs/${encodeURIComponent(result.slug)}`, { replace: true }) }
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Gagal menyimpan dokumen.') }
    finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">DOKUMEN / {doc ? 'SUNTING' : 'BARU'}</p><h1 className="break-words text-3xl font-semibold tracking-tight">{doc ? doc.title : 'Dokumen baru'}</h1></div><Button variant="ghost" asChild><Link to="/app/docs">← Semua dokumen</Link></Button></div>
    {failure && <Alert variant="destructive" role="alert"><AlertDescription>{failure}</AlertDescription></Alert>}{notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <Card><CardContent><form onSubmit={save} className="space-y-4"><fieldset disabled={busy} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="doc-title">Judul</Label><Input id="doc-title" required maxLength={160} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></div>
        <div className="space-y-2"><Label htmlFor="doc-slug">Slug</Label><Input id="doc-slug" required pattern="[a-z0-9][a-z0-9\-]{0,79}" maxLength={80} disabled={!!doc} value={form.slug} onChange={e => setForm({ ...form, slug: e.target.value })} /></div>
      </div>
      <div className="space-y-2"><Label htmlFor="doc-space">Ruang</Label><select id="doc-space" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.space_id ?? ''} onChange={(e) => setForm({ ...form, space_id: e.target.value ? Number(e.target.value) : null })}><option value="">Umum</option>{spaces.map((space) => <option key={space.id} value={space.id}>{space.title}</option>)}</select></div>
      <div className="space-y-2"><Label htmlFor="doc-content">Isi Markdown</Label><Textarea id="doc-content" required maxLength={100000} className="min-h-[320px] resize-y font-mono text-sm leading-relaxed" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} aria-describedby="doc-help"/><p id="doc-help" className="text-xs text-muted-foreground">[[slug-dokumen]] membuat tautan dokumen. Maksimal 100.000 karakter.</p></div>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan dokumen'}</Button>{dirty && <span role="status" className="self-center text-xs text-amber-700">Ada perubahan belum disimpan</span>}</div>
    </fieldset></form></CardContent></Card>
    <section className="grid min-w-0 gap-4 lg:grid-cols-2">
      <Card className="min-w-0"><CardContent><h2 className="mb-3 font-semibold">Pratinjau</h2>
        <div className="max-h-[36rem] overflow-auto break-words text-sm leading-relaxed"><Markdown source={form.content} /></div>
      </CardContent></Card>
      <Card className="min-w-0"><CardContent><h2 className="mb-3 font-semibold">Memori tertaut</h2>
        {doc?.memories.length ? <ul className="space-y-3">{doc.memories.map(memory => <li key={memory.id} className="rounded-md border p-3">
          <Link className="text-sm font-medium text-primary underline" to={`/app?view=${memory.id}`}>Memori #{memory.id}</Link>
          <p className="mt-1 break-words text-sm text-muted-foreground">{memory.content}</p>
        </li>)}</ul> : <p className="text-sm text-muted-foreground">Memori dengan [[{form.slug || 'slug'}]] akan muncul di sini.</p>}
      </CardContent></Card>
    </section>
    {doc && <><Button variant="destructive" disabled={busy} onClick={() => setDeleting(true)}>Hapus dokumen</Button>
      <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive title="Hapus dokumen?" description="Isi dokumen dan indeksnya akan dihapus. Memori tertaut tetap tersimpan." confirmLabel="Hapus" onConfirm={async () => {
        await request(`${ENDPOINT}/${doc.slug}`, 'DELETE')
        bypass.current = true
        await navigate('/app/docs', { replace: true })
      }} /></>}
  </div>
}
