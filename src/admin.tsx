/** @jsxImportSource react */
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider, Link, NavLink, Outlet, useLoaderData, useRevalidator, useRouteError } from 'react-router-dom'
import routes from '~react-pages'
import { request, type Workspace } from '@/admin/shared'
import { APP_NAME } from '@/app.config'
import { Button } from '@/admin/components/ui/button'
import { Card, CardContent } from '@/admin/components/ui/card'
import { Alert, AlertDescription } from '@/admin/components/ui/alert'
import { useState } from 'react'
import type { AuthUser } from '@/features/auth/contract'
import Password from '@/features/auth/admin/Password'

type AuthData = { user: AuthUser }

function Logout() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <div><Button variant="ghost" disabled={busy} onClick={async () => {
    setBusy(true); setError('')
    try { await request('/api/auth/logout', 'POST'); window.location.assign('/admin/login') }
    catch (error) { setError(error instanceof Error ? error.message : 'Gagal keluar.'); setBusy(false) }
  }}>{busy ? 'Keluar…' : 'Keluar'}</Button>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>
}

function Layout() {
  const data = useLoaderData() as AuthData | null
  const revalidator = useRevalidator()
  if (!data) return null
  if (data.user.must_change_password) return <main className="mx-auto max-w-2xl space-y-6 px-5 py-10"><Logout /><Password /></main>
  return <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
    <aside className="flex flex-wrap items-center gap-5 border-b bg-muted px-5 py-5 md:sticky md:top-0 md:h-screen md:flex-col md:items-stretch md:border-r md:border-b-0 md:px-5 md:py-9">
      <Link className="px-2 text-2xl font-bold tracking-tight" to="/admin">{APP_NAME}<small className="mt-3 hidden text-[9px] font-medium tracking-[2px] text-muted-foreground md:block">ADMIN</small></Link>
      <nav className="order-3 flex w-full gap-2 border-t pt-4 md:order-none md:grid md:border-0 md:pt-0" aria-label="Navigasi admin">
        {[
          { path: '/admin', label: 'Dashboard', icon: '◫' },
          ...(data.user.role === 'admin' ? [{ path: '/admin/users', label: 'Pengguna', icon: '○' }] : []),
        ].map((item) => <Button key={item.path} asChild variant="ghost" className="h-auto flex-1 justify-start px-3 py-3 text-xs aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground md:flex-none"><NavLink to={item.path} end={item.path === '/admin'}><span className="text-base" aria-hidden="true">{item.icon}</span>{item.label}</NavLink></Button>)}
      </nav>
      <Button asChild variant="ghost" size="sm" className="ml-auto text-xs text-muted-foreground md:ml-0 md:justify-start"><a href="/" target="_blank" rel="noreferrer">↗ Lihat situs</a></Button>
      <div className="flex flex-wrap items-center gap-2 border-t pt-4 md:mt-auto md:grid md:pt-5" aria-label="Akun">
        <div className="px-3"><strong className="block text-xs font-medium">{data.user.username}</strong><small className="text-[10px] text-muted-foreground">{data.user.role}</small></div>
        <Button asChild variant="ghost" size="sm"><Link to="/admin/password">Ganti kata sandi</Link></Button>
        <Logout />
      </div>
    </aside>
    <div className="min-w-0"><header className="flex h-16 items-center justify-between gap-3 border-b bg-card px-5 text-xs md:px-9"><div className="flex items-center gap-3"><Link className="text-muted-foreground" to="/admin">{APP_NAME}</Link><span className="text-muted-foreground/50">/</span><strong className="font-medium">Admin</strong></div><Button asChild variant="outline" size="sm" className="text-xs"><a href="/" target="_blank" rel="noreferrer">Buka situs ↗</a></Button></header>
      <main className="mx-auto max-w-[1440px] px-5 pt-8 md:px-9 md:pt-11"><Outlet context={{ ...data, refresh: revalidator.revalidate } satisfies Workspace} /><footer className="mt-10 border-t py-6 text-[10px] text-muted-foreground">{APP_NAME}</footer></main>
    </div>
  </div>
}

function LoadError() {
  const error = useRouteError()
  return <main className="mx-auto max-w-xl px-5 py-20"><Card><CardContent className="space-y-5"><p className="text-xs font-semibold tracking-widest text-primary">ADMIN</p><h1 className="text-2xl font-semibold">Admin belum bisa dimuat.</h1><Alert variant="destructive"><AlertDescription>{error instanceof Error ? error.message : 'Terjadi kesalahan.'}</AlertDescription></Alert><div className="flex flex-wrap gap-3"><Button onClick={() => window.location.reload()}>Coba lagi</Button><Button asChild variant="outline"><a href="/">Kembali ke situs</a></Button></div></CardContent></Card></main>
}

const router = createBrowserRouter([{
  path: '/', element: <Layout />, errorElement: <LoadError />,
  loader: async () => {
    const me = await request<{ setup: boolean; user: AuthUser | null }>('/api/auth/me')
    if (me.setup || !me.user) { window.location.assign(me.setup ? '/admin/register' : '/admin/login'); return null }
    if (me.user.must_change_password) {
      if (window.location.pathname !== '/admin/password') { window.location.assign('/admin/password'); return null }
    }
    return { user: me.user }
  },
  children: routes,
}])
createRoot(document.getElementById('admin-root')!).render(<RouterProvider router={router} />)
