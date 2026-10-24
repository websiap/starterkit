/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useOutletContext, useParams, useNavigate } from 'react-router-dom'
import { request, date, type Workspace } from '@/admin/shared'
import type { Post, PostInput, Category } from '@/posts'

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
  return <>
    <div className="page-heading"><div><p className="eyebrow">CATATAN & CERITA</p><h1>Semua artikel.</h1><p>Kelola cerita dan ide yang ingin kamu bagikan.</p></div><Link className="button" to="/admin/posts/new">＋ Tulis artikel</Link></div>
    {error && <div className="message error" role="alert">{error}</div>}{notice && <div className="message success" role="status">{notice}</div>}
    <section className="content-panel" aria-label="Daftar artikel"><div className="table-toolbar"><div className="filter-tabs" role="group" aria-label="Filter status">{[['all', 'Semua'], ['published', 'Terbit'], ['draft', 'Draf']].map(([value, label]) => <button key={value} className={status === value ? 'selected' : ''} aria-pressed={status === value} onClick={() => navigate(value === 'all' ? '/admin/posts' : `?status=${value}`)}>{label}</button>)}</div><div className="table-search"><select aria-label="Filter kategori" value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">Semua kategori</option><option value="null">Tanpa kategori</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><label className="search-box"><span aria-hidden="true">⌕</span><input aria-label="Cari artikel" placeholder="Cari artikel…" value={query} onChange={(event) => setQuery(event.target.value)} /></label></div></div>
      {!visible.length ? <div className="empty-state"><div className="empty-icon" aria-hidden="true">✎</div><h2>{posts.length ? 'Tidak ada artikel yang cocok.' : 'Cerita pertamamu menunggu.'}</h2><p>{posts.length ? 'Coba kata kunci atau filter yang berbeda.' : 'Ide kecil pun layak punya tempat.'}</p>{!posts.length && <Link className="button" to="/admin/posts/new">Tulis artikel pertama</Link>}</div> : <div className="table-scroll"><table><thead><tr><th scope="col">JUDUL ARTIKEL</th><th scope="col">KATEGORI</th><th scope="col">STATUS</th><th scope="col">DIPERBARUI</th><th scope="col"><span className="sr-only">Aksi</span></th></tr></thead><tbody>{visible.map((post) => <tr key={post.id}><td><Link className="article-title" to={`/admin/posts/${post.id}/edit`}>{post.title}</Link><span className="slug-text">/posts/{post.slug}</span></td><td className="category-cell">{categories.find((item) => item.id === post.category_id)?.name || 'Tanpa kategori'}</td><td><span className={`badge ${post.status}`}>● {post.status === 'published' ? 'Terbit' : 'Draf'}</span></td><td className="date-cell">{date.format(new Date(post.updated_at))}</td><td><div className="row-actions"><Link aria-label={`Edit ${post.title}`} to={`/admin/posts/${post.id}/edit`}>Edit ↗</Link><button className="row-delete" disabled={busy} onClick={() => remove(post)} aria-label={`Hapus ${post.title}`}>Hapus</button></div></td></tr>)}</tbody></table></div>}
      <div className="table-footer"><span>{visible.length} dari {posts.length} artikel</span><span>Ruang untuk hal-hal yang berarti.</span></div>
    </section>
  </>
}

