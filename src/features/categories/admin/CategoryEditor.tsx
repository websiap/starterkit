/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { request, useUnsaved, type Workspace } from '@/admin/shared'
import type { Category } from '@/features/categories/contract'
import Missing from '@/admin/components/Missing'
import { Button } from '@/admin/components/ui/button'
import { Input } from '@/admin/components/ui/input'
import { Label } from '@/admin/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/components/ui/card'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'

export default function CategoryRoute() {
  const { categories } = useOutletContext<Workspace>()
  const { id } = useParams()
  const selected = id ? categories.find((category) => String(category.id) === id) : undefined
  if (id && !selected) return <Missing />
  return <CategoryEditor key={id || 'new'} selected={selected} />
}

function CategoryEditor({ selected }: { selected?: Category }) {
  const { refresh } = useOutletContext<Workspace>()
  const initial = { name: selected?.name || '', slug: selected?.slug || '' }
  const [form, setForm] = useState(initial)
  const [baseline, setBaseline] = useState(initial)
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
      const data = await request<Category>(selected ? `/api/categories/${selected.id}` : '/api/categories', selected ? 'PUT' : 'POST', form)
      const saved = { name: data.name, slug: data.slug }
      setForm(saved); setBaseline(saved)
      await refresh()
      if (!selected) { bypass.current = true; await navigate(`/admin/categories/${data.id}/edit`, { replace: true }) }
      else setNotice('Kategori berhasil disimpan.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal menyimpan kategori.') }
    finally { setBusy(false) }
  }
  return <>
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">KATEGORI / {selected ? 'EDIT' : 'BARU'}</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{selected ? 'Sunting kategori.' : 'Kategori baru.'}</h1><p className="mt-2 text-sm text-muted-foreground">Kelompokkan artikel berdasarkan topik.</p></div><Button variant="ghost" asChild><Link to="/admin/categories">← Semua kategori</Link></Button></div>
    {error && <Alert variant="destructive" className="mb-6"><AlertDescription>{error}</AlertDescription></Alert>}{notice && <Alert className="mb-6" role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <form className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_280px]" onSubmit={save}><Card className="min-w-0"><CardHeader><CardTitle>Detail kategori</CardTitle></CardHeader><CardContent className="space-y-6"><div className="space-y-2"><Label htmlFor="category-name">Nama kategori</Label><Input autoFocus id="category-name" required maxLength={80} placeholder="Misalnya: Teknologi" value={form.name} disabled={busy} onChange={(event) => {
      const name = event.target.value
      setForm((current) => {
        const [previousSlug, nextSlug] = [current.name, name].map((value) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160).replace(/-$/g, ''))
        return { name, slug: !selected && (!current.slug || current.slug === previousSlug) ? nextSlug : current.slug }
      })
    }} /><p className="text-xs text-muted-foreground">Nama yang mudah dikenali. Maksimal 80 karakter.</p></div><div className="space-y-2"><Label htmlFor="category-slug">Slug kategori</Label><Input id="category-slug" required maxLength={160} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="teknologi" value={form.slug} disabled={busy} onChange={(event) => setForm({ ...form, slug: event.target.value })} /><p className="text-xs text-muted-foreground">Slug unik: huruf kecil, angka, dan tanda hubung.</p></div></CardContent></Card><aside><Card><CardHeader><CardTitle>Simpan kategori</CardTitle></CardHeader><CardContent className="space-y-3"><Button className="w-full" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan kategori'} ↗</Button><Button className="w-full" variant="outline" asChild><Link to="/admin/categories">Kembali ke kategori</Link></Button>{dirty && <p className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</p>}</CardContent></Card></aside></form>
  </>
}

