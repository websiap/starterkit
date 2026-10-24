/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { request, date, type Workspace } from '@/admin/shared'
import type { Post, PostInput, Category } from '@/posts'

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
  return <>
    <div className="page-heading"><div><p className="eyebrow">SUSUN CERITAMU</p><h1>Kelola kategori.</h1><p>Berikan tempat untuk setiap topik yang ingin kamu ceritakan.</p></div><Link className="button" to="/admin/categories/new">＋ Tambah kategori</Link></div>
    {error && <div className="message error" role="alert">{error}</div>}{notice && <div className="message success" role="status">{notice}</div>}
    <section className="content-panel" aria-label="Daftar kategori"><div className="table-toolbar"><h2 className="toolbar-title">{categories.length} kategori</h2><label className="search-box"><span aria-hidden="true">⌕</span><input aria-label="Cari kategori" placeholder="Cari kategori…" value={query} onChange={(event) => setQuery(event.target.value)} /></label></div>{visible.length ? <div className="table-scroll"><table><thead><tr><th scope="col">NAMA KATEGORI</th><th scope="col">SLUG</th><th scope="col">ARTIKEL</th><th scope="col"><span className="sr-only">Aksi</span></th></tr></thead><tbody>{visible.map((category) => <tr key={category.id}><td><Link className="article-title" to={`/admin/categories/${category.id}/edit`}>{category.name}</Link></td><td className="category-cell">{category.slug}</td><td className="category-cell">{category.post_count} artikel</td><td><div className="row-actions"><Link to={`/admin/categories/${category.id}/edit`} aria-label={`Edit kategori ${category.name}`}>Edit ↗</Link><button className="row-delete" disabled={busy} onClick={() => remove(category)} aria-label={`Hapus kategori ${category.name}`}>Hapus</button></div></td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon" aria-hidden="true">▦</div><h2>{categories.length ? 'Kategori tidak ditemukan.' : 'Setiap cerita punya topik.'}</h2><p>{categories.length ? 'Coba kata kunci lain.' : 'Buat kategori pertama, lalu gunakan pada artikelmu.'}</p>{!categories.length && <Link className="button" to="/admin/categories/new">Tambah kategori pertama</Link>}</div>}<div className="table-footer"><span>{visible.length} dari {categories.length} kategori</span><span>Menghapus kategori tidak menghapus artikel.</span></div></section>
  </>
}

