/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { date, type Workspace } from '@/admin/shared'

export default function Dashboard() {
  const { posts, categories } = useOutletContext<Workspace>()
  const published = posts.filter((post) => post.status === 'published').length
  return <>
    <div className="page-heading"><div><p className="eyebrow">RUANG UNTUK IDEMU</p><h1>Selamat datang di ruangmu.</h1><p>Ringkasan cerita dan ide yang sedang tumbuh.</p></div><Link className="button" to="/admin/posts/new">＋ Tulis artikel</Link></div>
    <section className="stats dashboard-stats" aria-label="Ringkasan konten">{[['Total artikel', posts.length, 'cerita di ruangmu', '/admin/posts'], ['Sudah terbit', published, 'bisa dibaca siapa saja', '/admin/posts?status=published'], ['Masih draf', posts.length - published, 'ide yang sedang tumbuh', '/admin/posts?status=draft'], ['Kategori', categories.length, 'kelompokkan ceritamu', '/admin/categories']].map(([label, count, caption, href]) => <Link className="stat-card" to={String(href)} key={label}><span>{label} <span aria-hidden="true">↗</span></span><strong>{count}<small>{caption}</small></strong></Link>)}</section>
    <div className="dashboard-columns"><section className="content-panel"><div className="panel-heading"><h2>Terakhir diperbarui</h2><Link to="/admin/posts">Semua artikel ↗</Link></div>{posts.length ? <ul className="recent-list">{posts.slice(0, 5).map((post) => <li key={post.id}><Link to={`/admin/posts/${post.id}/edit`}><strong>{post.title}</strong><span>{date.format(new Date(post.updated_at))} · {post.status === 'published' ? 'Terbit' : 'Draf'}</span></Link><span aria-hidden="true">↗</span></li>)}</ul> : <div className="empty-state"><h2>Cerita pertamamu menunggu.</h2><p>Mulai dari satu ide kecil.</p><Link className="button" to="/admin/posts/new">Tulis artikel pertama</Link></div>}</section><section className="content-panel quick-start"><p className="eyebrow">MULAI DARI SINI</p><h2>Satu ruang, banyak cerita.</h2><p>Susun artikelmu ke dalam kategori supaya lebih mudah ditemukan dan dikelola.</p><Link className="button secondary" to="/admin/categories">Kelola kategori ↗</Link><div className="access-note">Tanpa login. Batasi akses admin dan API jika situs dibuka ke internet.</div></section></div>
  </>
}

