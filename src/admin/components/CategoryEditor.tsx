/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { request, useUnsaved, type Workspace } from '@/admin/shared'
import type { Post, PostInput, Category } from '@/posts'
import Missing from '@/admin/components/Missing'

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
    <div className="page-heading"><div><p className="eyebrow">KATEGORI / {selected ? 'EDIT' : 'BARU'}</p><h1>{selected ? 'Sunting kategori.' : 'Kategori baru.'}</h1><p>Kelompokkan artikel berdasarkan topik.</p></div><Link className="back-link editor-back" to="/admin/categories">← Semua kategori</Link></div>
    {error && <div className="message error" role="alert">{error}</div>}{notice && <div className="message success" role="status">{notice}</div>}
    <form className="category-form editor-settings" onSubmit={save}><label htmlFor="category-name">Nama kategori</label><input autoFocus id="category-name" required maxLength={80} placeholder="Misalnya: Teknologi" value={form.name} disabled={busy} onChange={(event) => {
      const name = event.target.value
      setForm((current) => {
        const [previousSlug, nextSlug] = [current.name, name].map((value) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160).replace(/-$/g, ''))
        return { name, slug: !selected && (!current.slug || current.slug === previousSlug) ? nextSlug : current.slug }
      })
    }} /><p className="field-help">Nama yang mudah dikenali. Maksimal 80 karakter.</p><label htmlFor="category-slug">Slug kategori</label><input id="category-slug" required maxLength={160} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="teknologi" value={form.slug} disabled={busy} onChange={(event) => setForm({ ...form, slug: event.target.value })} /><p className="field-help">Slug unik: huruf kecil, angka, dan tanda hubung.</p>{dirty && <p className="unsaved" role="status">Ada perubahan belum disimpan</p>}<div className="category-form-actions"><button className="button" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan kategori'} ↗</button><Link className="button secondary" to="/admin/categories">Kembali ke kategori</Link></div></form>
  </>
}

