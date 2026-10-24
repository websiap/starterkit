/** @jsxImportSource react */
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider, Link, NavLink, Outlet, useLoaderData, useRevalidator, useRouteError } from 'react-router-dom'
import routes from '~react-pages'
import { request, type Data, type Workspace } from '@/admin/shared'
import type { Post } from '@/features/posts/contract'
import type { Category } from '@/features/categories/contract'
import { Button } from '@/admin/components/ui/button'
import { Badge } from '@/admin/components/ui/badge'
import { Card, CardContent } from '@/admin/components/ui/card'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'

function Layout() {
  const data = useLoaderData() as Data
  const revalidator = useRevalidator()
  return <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
    <aside className="flex flex-wrap items-center gap-5 border-b bg-muted px-5 py-5 md:sticky md:top-0 md:h-screen md:flex-col md:items-stretch md:border-r md:border-b-0 md:px-5 md:py-9">
      <Link className="px-2 text-3xl font-bold tracking-[-2px]" to="/admin">ruang<span className="text-primary">.</span><small className="mt-3 hidden text-[9px] font-medium tracking-[2px] text-muted-foreground md:block">CONTENT STUDIO</small></Link>
      <p className="mt-9 mb-0 hidden px-3 text-[10px] font-medium tracking-widest text-muted-foreground md:block">RUANG KERJA</p>
      <nav className="order-3 flex w-full gap-2 border-t pt-4 md:order-none md:grid md:border-0 md:pt-0" aria-label="Navigasi admin">
        {[
          { path: '/admin', label: 'Dashboard', icon: '◫', count: undefined },
          { path: '/admin/posts', label: 'Artikel', icon: '▤', count: data.posts.length },
          { path: '/admin/categories', label: 'Kategori', icon: '▦', count: data.categories.length },
        ].map((item) => <Button key={item.path} asChild variant="ghost" className="h-auto flex-1 justify-start px-3 py-3 text-xs aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground md:flex-none"><NavLink to={item.path} end={item.path === '/admin'}><span className="text-base" aria-hidden="true">{item.icon}</span>{item.label}{item.count !== undefined && <Badge variant="secondary" className="ml-auto px-1.5 text-[10px]">{item.count}</Badge>}</NavLink></Button>)}
      </nav>
      <Button asChild variant="ghost" size="sm" className="ml-auto text-xs text-muted-foreground md:ml-0 md:justify-start"><a href="/" target="_blank" rel="noreferrer">↗ Lihat situs</a></Button>
      <div className="mt-auto hidden items-center gap-3 border-t pt-5 md:flex"><span className="grid size-9 place-items-center rounded-lg border bg-secondary text-primary" aria-hidden="true">R</span><div><strong className="block text-xs font-medium">Ruang pribadi</strong><small className="text-[10px] text-muted-foreground">Tanpa login · SQLite</small></div><span className="ml-auto size-1.5 rounded-full bg-primary" title="Tanpa autentikasi" /></div>
    </aside>
    <div className="min-w-0"><header className="flex h-16 items-center justify-between gap-3 border-b bg-card px-5 text-xs md:px-9"><div className="flex items-center gap-3"><Link className="text-muted-foreground" to="/admin">Ruang kerja</Link><span className="text-muted-foreground/50">/</span><strong className="font-medium">Content Studio</strong></div><Button asChild variant="outline" size="sm" className="text-xs"><a href="/" target="_blank" rel="noreferrer">Buka situs ↗</a></Button></header>
      <main className="mx-auto max-w-[1440px] px-5 pt-8 md:px-9 md:pt-11"><Outlet context={{ ...data, refresh: revalidator.revalidate } satisfies Workspace} /><footer className="mt-10 flex justify-between gap-5 border-t py-6 text-[10px] text-muted-foreground"><span><strong className="font-semibold">ruang.</strong><span className="ml-2 border-l pl-2">Content Studio</span></span><span className="text-right">Sederhana, supaya kamu fokus berkarya.</span></footer></main>
    </div>
  </div>
}

function LoadError() {
  const error = useRouteError()
  return <main className="mx-auto max-w-xl px-5 py-20"><Card><CardContent className="space-y-5"><p className="text-xs font-semibold tracking-widest text-primary">CONTENT STUDIO</p><h1 className="text-2xl font-semibold">Ruang kerja belum bisa dimuat.</h1><Alert variant="destructive"><AlertDescription>{error instanceof Error ? error.message : 'Terjadi kesalahan.'}</AlertDescription></Alert><div className="flex flex-wrap gap-3"><Button onClick={() => window.location.reload()}>Coba lagi</Button><Button asChild variant="outline"><a href="/">Kembali ke situs</a></Button></div></CardContent></Card></main>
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
