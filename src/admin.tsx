/** @jsxImportSource react */
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider, Link, NavLink, Outlet, useLoaderData, useRevalidator, useRouteError } from 'react-router-dom'
import routes from '~react-pages'
import { request, type Data, type Workspace } from '@/admin/shared'
import type { Post, Category } from '@/posts'

function Layout() {
  const data = useLoaderData() as Data
  const revalidator = useRevalidator()
  return <div className="admin-shell">
    <aside className="sidebar">
      <Link className="brand" to="/admin">ruang<span>.</span><small>CONTENT STUDIO</small></Link>
      <div className="sidebar-label">RUANG KERJA</div>
      <nav className="admin-nav" aria-label="Navigasi admin">
        <NavLink to="/admin" end className={({ isActive }) => isActive ? 'sidebar-active' : 'sidebar-site'}><span aria-hidden="true">◫</span> Dashboard</NavLink>
        <NavLink to="/admin/posts" className={({ isActive }) => isActive ? 'sidebar-active' : 'sidebar-site'}><span aria-hidden="true">▤</span> Artikel <span className="nav-count">{data.posts.length}</span></NavLink>
        <NavLink to="/admin/categories" className={({ isActive }) => isActive ? 'sidebar-active' : 'sidebar-site'}><span aria-hidden="true">▦</span> Kategori <span className="nav-count">{data.categories.length}</span></NavLink>
      </nav>
      <a className="sidebar-site" href="/" target="_blank" rel="noreferrer"><span aria-hidden="true">↗</span> Lihat situs</a>
      <div className="sidebar-bottom"><span className="workspace-icon" aria-hidden="true">R</span><div><strong>Ruang pribadi</strong><small>Tanpa login · SQLite</small></div><span className="online-dot" title="Tanpa autentikasi" /></div>
    </aside>
    <div className="admin-body"><header className="admin-topbar"><div><Link className="breadcrumb" to="/admin">Ruang kerja</Link><span className="breadcrumb-divider">/</span><strong>Content Studio</strong></div><a href="/" target="_blank" rel="noreferrer">Buka situs ↗</a></header>
      <main className="workspace"><Outlet context={{ ...data, refresh: revalidator.revalidate } satisfies Workspace} /><footer className="admin-footer"><span>ruang. <span>Content Studio</span></span><span>Sederhana, supaya kamu fokus berkarya.</span></footer></main>
    </div>
  </div>
}

function LoadError() {
  const error = useRouteError()
  return <main className="load-error"><p className="eyebrow">CONTENT STUDIO</p><h1>Ruang kerja belum bisa dimuat.</h1><p role="alert">{error instanceof Error ? error.message : 'Terjadi kesalahan.'}</p><button className="button" onClick={() => window.location.reload()}>Coba lagi</button><a className="back-link" href="/">Kembali ke situs</a></main>
}

const router = createBrowserRouter([{
  path: '/', element: <Layout />, errorElement: <LoadError />,
  loader: async () => {
    const [posts, categories] = await Promise.all([request<Post[]>('/api/posts'), request<Category[]>('/api/categories')])
    return { posts, categories }
  },
  children: routes,
}])
createRoot(document.getElementById('admin-root')!).render(<RouterProvider router={router} />)
