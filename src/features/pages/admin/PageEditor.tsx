/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { request, useUnsaved, type Workspace } from '@/admin/shared'
import type { Page, PageInput } from '@/features/pages/contract'
import { pageTree } from './tree'
import Missing from '@/admin/components/Missing'
import { Button } from '@/admin/components/ui/button'
import { Input } from '@/admin/components/ui/input'
import { Textarea } from '@/admin/components/ui/textarea'
import { Label } from '@/admin/components/ui/label'
import { Card, CardContent } from '@/admin/components/ui/card'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'

const empty: PageInput = { title: '', slug: '', content: '', status: 'draft', parent_id: null }
const slugify = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160).replace(/-$/g, '')

export default function PageRoute() {
  const { pages } = useOutletContext<Workspace>()
  const { id } = useParams()
  const selected = id ? pages.find((page) => String(page.id) === id) : undefined
  if (id && !selected) return <Missing />
  return <PageEditor key={id || 'new'} selected={selected} />
}

function PageEditor({ selected }: { selected?: Page }) {
  const { pages, refresh } = useOutletContext<Workspace>()
  const [form, setForm] = useState<PageInput>(selected ? { title: selected.title, slug: selected.slug, content: selected.content, status: selected.status, parent_id: selected.parent_id } : empty)
  const [baseline, setBaseline] = useState<PageInput>(form)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const bypass = useUnsaved(dirty, busy)
  const navigate = useNavigate()
  const excluded = new Set(selected ? [selected.id, ...pageTree(pages, selected.id).map(({ page }) => page.id)] : [])
  const parent = pages.find((page) => page.id === form.parent_id)
  const path = `${parent?.path || ''}/${form.slug}`
  const structural = Boolean(selected && (form.slug.trim() !== baseline.slug || form.parent_id !== baseline.parent_id))

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || (structural && !window.confirm('Mengubah slug atau induk mengubah URL halaman ini dan semua turunannya. URL lama akan menjadi 404. Simpan perubahan?'))) return
    setBusy(true); setError(''); setNotice('')
    try {
      const data = await request<Page>(selected ? `/api/pages/${selected.id}` : '/api/pages', selected ? 'PUT' : 'POST', form)
      const saved: PageInput = { title: data.title, slug: data.slug, content: data.content, status: data.status, parent_id: data.parent_id }
      setForm(saved); setBaseline(saved)
      await refresh()
      if (!selected) { bypass.current = true; await navigate(`/admin/pages/${data.id}/edit`, { replace: true }) }
      else setNotice(data.effective_published ? 'Halaman tersimpan dan tampil di situs.' : 'Halaman tersimpan, tetapi belum tampil di situs. Halaman dan semua induknya harus terbit.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal menyimpan halaman.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-4"><h1 className="text-3xl font-semibold tracking-tight">{selected ? 'Sunting halaman.' : 'Buat halaman baru.'}</h1><Button variant="ghost" asChild><Link to="/admin/pages">Kembali ke halaman</Link></Button></div>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}{notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <form onSubmit={save}><Card><CardContent className="space-y-6">
      <div className="space-y-2"><Label htmlFor="title">Judul halaman</Label><Input autoFocus id="title" required maxLength={200} disabled={busy} value={form.title} onChange={(event) => { const title = event.target.value; setForm((current) => ({ ...current, title, slug: !selected && (!current.slug || current.slug === slugify(current.title)) ? slugify(title) : current.slug })) }} /></div>
      <div className="space-y-2"><Label htmlFor="parent">Halaman induk</Label><select id="parent" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" disabled={busy} value={form.parent_id ?? ''} onChange={(event) => setForm({ ...form, parent_id: event.target.value ? Number(event.target.value) : null })}><option value="">Tanpa induk (akar)</option>{pageTree(pages).filter(({ page }) => !excluded.has(page.id)).map(({ page, depth }) => <option key={page.id} value={page.id}>{'— '.repeat(depth)}{page.title} ({page.path})</option>)}</select></div>
      <div className="space-y-2"><Label htmlFor="slug">Slug halaman</Label><Input id="slug" required maxLength={160} pattern="[a-z0-9]+(-[a-z0-9]+)*" disabled={busy} value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} /><p className="text-xs text-muted-foreground">Huruf kecil, angka, dan tanda hubung. Slug akar admin, api, posts, assets, dan src dicadangkan.</p><p className="break-all text-sm" aria-live="polite">Pratinjau URL: {path}</p></div>
      {selected && <Alert><AlertDescription>Mengubah slug atau induk akan mengubah URL halaman ini dan semua turunannya. URL lama akan menjadi 404, tanpa pengalihan.</AlertDescription></Alert>}
      <div className="space-y-2"><Label htmlFor="content">Isi halaman (teks biasa)</Label><Textarea id="content" className="min-h-[420px] leading-relaxed" required maxLength={100000} disabled={busy} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} /><p className="text-xs text-muted-foreground">Paragraf dan baris baru dipertahankan. {form.content.length.toLocaleString('id-ID')} / 100.000 karakter</p></div>
      <div className="space-y-2"><Label htmlFor="status">Status publikasi</Label><select id="status" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" disabled={busy} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as PageInput['status'] })}><option value="draft">Draf</option><option value="published">Terbit</option></select><p className="text-xs text-muted-foreground">Halaman hanya tampil di situs jika halaman ini dan semua induknya terbit.</p></div>
      <div className="flex flex-wrap items-center gap-4"><Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan halaman'}</Button>{selected?.effective_published && <Button variant="outline" asChild><a href={selected.path} target="_blank" rel="noreferrer">Lihat halaman terbit</a></Button>}{dirty && <p className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</p>}</div>
    </CardContent></Card></form>
  </div>
}
