/** @jsxImportSource react */
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, NavLink, Outlet, RouterProvider, useLoaderData, useRevalidator, useRouteError, type RouteObject } from 'react-router-dom'
import { APP_NAME } from '@/app.config'
import type { AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { request, type Workspace } from '@/ui/shared'

type NavItem = { path: string; label: string; icon: string }
type Area = {
  /** URL prefix and label, e.g. `/app` and `Aplikasi`. */
  base: '/app' | '/admin'
  label: string
  nav: NavItem[]
  /** Full-page link to the other SPA, shown when the user may open it. */
  crossLink?: (user: AuthUser) => { href: string; label: string } | null
  adminOnly?: boolean
  routes: RouteObject[]
}

function Logout() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <div><Button variant="ghost" size="sm" disabled={busy} onClick={async () => {
    setBusy(true); setError('')
    try { await request('/api/auth/logout', 'POST'); window.location.assign('/login') }
    catch (error) { setError(error instanceof Error ? error.message : 'Gagal keluar.'); setBusy(false) }
  }}>{busy ? 'Keluar…' : 'Keluar'}</Button>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>
}

function Layout({ area }: { area: Area }) {
  const data = useLoaderData() as { user: AuthUser } | null
  const revalidator = useRevalidator()
  if (!data) return null
  const cross = area.crossLink?.(data.user)
  return <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
    <aside className="flex flex-wrap items-center gap-5 border-b bg-muted px-5 py-5 md:sticky md:top-0 md:h-screen md:flex-col md:items-stretch md:border-r md:border-b-0 md:px-5 md:py-9">
      <Link className="px-2 text-2xl font-bold tracking-tight" to={area.base}>{APP_NAME}<small className="mt-3 hidden text-[9px] font-medium tracking-[2px] text-muted-foreground uppercase md:block">{area.label}</small></Link>
      <nav className="order-3 flex w-full gap-2 border-t pt-4 md:order-none md:mt-6 md:grid md:border-0 md:pt-0" aria-label={`Navigasi ${area.label}`}>
        {area.nav.map((item) => <Button key={item.path} asChild variant="ghost" className="h-auto flex-1 justify-start px-3 py-3 text-xs aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground md:flex-none"><NavLink to={item.path} end={item.path === area.base}><span className="text-base" aria-hidden="true">{item.icon}</span>{item.label}</NavLink></Button>)}
      </nav>
      {cross && <Button asChild variant="ghost" size="sm" className="ml-auto text-xs text-muted-foreground md:ml-0 md:justify-start"><a href={cross.href}>↗ {cross.label}</a></Button>}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4 md:mt-auto md:grid md:pt-5" aria-label="Akun">
        <div className="px-3"><strong className="block text-xs font-medium">{data.user.username}</strong><small className="text-[10px] text-muted-foreground">{data.user.role}</small></div>
        <Button asChild variant="ghost" size="sm"><a href="/password">Ganti kata sandi</a></Button>
        <Logout />
      </div>
    </aside>
    <main className="mx-auto w-full max-w-[1440px] min-w-0 px-5 pt-8 pb-12 md:px-9 md:pt-11"><Outlet context={{ user: data.user, refresh: revalidator.revalidate } satisfies Workspace} /></main>
  </div>
}

/** Shown while the first loader runs. Styled by the inline CSS of the server shell (src/index.tsx). */
function Loading() {
  return <div className="spa-loading" role="status"><span>Memuat…</span></div>
}

function LoadError() {
  const error = useRouteError()
  return <main className="mx-auto max-w-xl px-5 py-20"><Card><CardContent className="space-y-5"><h1 className="text-2xl font-semibold">Halaman belum bisa dimuat.</h1><Alert variant="destructive"><AlertDescription>{error instanceof Error ? error.message : 'Terjadi kesalahan.'}</AlertDescription></Alert><div className="flex flex-wrap gap-3"><Button onClick={() => window.location.reload()}>Coba lagi</Button><Button asChild variant="outline"><a href="/">Kembali ke situs</a></Button></div></CardContent></Card></main>
}

/**
 * Mounts one SPA area. The server already redirects unauthenticated, password-change, and
 * non-admin requests; the loader repeats those checks for client-side navigation after a session ends.
 */
export function mountArea(area: Area) {
  const router = createBrowserRouter([{
    // Generated route paths already include the area prefix (baseRoute), so the layout sits at the root.
    path: '/', element: <Layout area={area} />, errorElement: <LoadError />, hydrateFallbackElement: <Loading />,
    loader: async () => {
      const me = await request<{ setup: boolean; user: AuthUser | null }>('/api/auth/me')
      const redirect = me.setup ? '/setup'
        : !me.user ? `/login?next=${encodeURIComponent(window.location.pathname)}`
        : me.user.must_change_password ? '/password'
        : area.adminOnly && me.user.role !== 'admin' ? '/app'
        : null
      if (redirect) { window.location.assign(redirect); return null }
      return { user: me.user! }
    },
    children: area.routes,
  }])
  createRoot(document.getElementById('spa-root')!).render(<RouterProvider router={router} />)
}
