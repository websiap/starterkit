/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { request, useUnsaved, type Workspace } from '@/admin/shared'
import type { Post, PostInput, Category } from '@/posts'
import Missing from '@/admin/components/Missing'

const empty: PostInput = { title: '', slug: '', content: '', status: 'draft', category_id: null }
export default function PostRoute() {
  const { posts } = useOutletContext<Workspace>()
  const { id } = useParams()
  const selected = id ? posts.find((post) => String(post.id) === id) : undefined
  if (id && !selected) return <Missing />
  return <PostEditor key={id || 'new'} selected={selected} />
}

function PostEditor({ selected }: { selected?: Post }) {
  const { categories, refresh } = useOutletContext<Workspace>()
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
      const data = await request<Post>(selected ? `/api/posts/${selected.id}` : '/api/posts', selected ? 'PUT' : 'POST', form)
      const saved = { title: data.title, slug: data.slug, content: data.content, status: data.status, category_id: data.category_id }
      setForm(saved); setBaseline(saved)
      await refresh()
      if (!selected) { bypass.current = true; await navigate(`/admin/posts/${data.id}/edit`, { replace: true }) }
      else setNotice(data.status === 'published' ? 'Artikel tersimpan dan terbit di situs.' : 'Draf tersimpan. Belum tampil di situs publik.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal menyimpan artikel.') }
    finally { setBusy(false) }
  }
  return <>
    <div className="page-heading"><div><p className="eyebrow">ARTIKEL / {selected ? 'EDIT' : 'BARU'}</p><h1>{selected ? 'Sunting cerita.' : 'Mulai cerita baru.'}</h1><p>Susun kata, bagikan sudut pandangmu.</p></div><Link className="back-link editor-back" to="/admin/posts">← Semua artikel</Link></div>
    {error && <div className="message error" role="alert">{error}</div>}{notice && <div className="message success" role="status">{notice}</div>}
    <form className="editor" onSubmit={save}><div className="editor-main"><label htmlFor="title">Judul artikel</label><input autoFocus id="title" className="title-input" placeholder="Sebuah judul yang berarti…" required maxLength={200} value={form.title} disabled={busy} onChange={(event) => {
      const title = event.target.value
      setForm((current) => {
        const [previousSlug, nextSlug] = [current.title, title].map((value) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160).replace(/-$/g, ''))
        return { ...current, title, slug: !selected && (!current.slug || current.slug === previousSlug) ? nextSlug : current.slug }
      })
    }} /><div className="content-label"><label htmlFor="content">Isi cerita</label><span>Teks biasa</span></div><textarea id="content" required maxLength={100000} placeholder="Setiap cerita dimulai dari sini. Tuliskan idemu…" value={form.content} disabled={busy} onChange={(event) => setForm({ ...form, content: event.target.value })} /><div className="editor-footnote">Paragraf dan baris baru dipertahankan.<span>{form.content.length.toLocaleString('id-ID')} / 100.000 karakter</span></div></div>
      <aside className="editor-settings"><h2>Pengaturan artikel</h2><label htmlFor="slug">Alamat artikel</label><span className="field-prefix">/posts/</span><input id="slug" required maxLength={160} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} disabled={busy} onChange={(event) => setForm({ ...form, slug: event.target.value })} /><p className="field-help">Huruf kecil, angka, dan tanda hubung.</p><label htmlFor="category">Kategori</label><select id="category" value={form.category_id ?? ''} disabled={busy} onChange={(event) => setForm({ ...form, category_id: event.target.value ? Number(event.target.value) : null })}><option value="">Tanpa kategori</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select><p className="field-help"><Link to="/admin/categories">Kelola kategori ↗</Link></p><label htmlFor="status">Status publikasi</label><select id="status" value={form.status} disabled={busy} onChange={(event) => setForm({ ...form, status: event.target.value as PostInput['status'] })}><option value="draft">Draf — hanya di admin</option><option value="published">Terbit — tampil di situs</option></select><p className="field-help">{form.status === 'draft' ? 'Simpan dulu, terbitkan saat kamu siap.' : 'Artikel tampil di situs setelah disimpan.'}</p><button className="button save-button" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan artikel'} ↗</button><Link className="button secondary" to="/admin/posts">Kembali ke artikel</Link>{dirty && <p className="unsaved" role="status">Ada perubahan belum disimpan</p>}{selected?.status === 'published' && <a className="preview-link" target="_blank" rel="noreferrer" href={`/posts/${selected.slug}`}>Lihat artikel terbit ↗</a>}</aside>
    </form>
  </>
}

