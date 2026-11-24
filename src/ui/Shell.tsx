/** @jsxImportSource react */
import { useState, type ComponentType } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ArrowLeftRight, ChevronsUpDown, ExternalLink, LogOut, SunMoon, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, NavLink, Outlet, useLocation, RouterProvider, useLoaderData, useRevalidator, useRouteError, type RouteObject } from 'react-router-dom'
import { useSiteTitle } from '@/ui/site'
import type { AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/ui/components/avatar'
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/ui/components/breadcrumb'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Separator } from '@/ui/components/separator'
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar } from '@/ui/components/sidebar'
import { Toaster } from '@/ui/components/sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { queryClient, request, type Workspace } from '@/ui/shared'
import { ThemeRadioItems } from '@/ui/ThemeMenu'
import { COMBINED_AREAS, PROJECT, roleLabel } from '@/app.config'
import { CommandPalette, PaletteButton } from '@/ui/command/CommandPalette'
import { commandList, searchers } from '@/ui/command/commands'
import { BUILD } from '@/server/build'
import { liveCommit, reloadOnNavigation, updateWatcher, watchForUpdates } from '@/ui/update'
import { UpdateBanner } from '@/ui/UpdateBanner'
import { areaLayout, clientHooks, headerSlots, logoutThrough, navGroups, navLinks, type AreaLayoutProps, type ClientPlugin } from '@/ui/pages'

type Area = {
  /** URL prefix and label, e.g. `/app` and `Aplikasi`. */
  base: '/app' | '/admin'
  label: string
  /** Full-page link to the other SPA, shown when the user may open it. */
  crossLink?: (user: AuthUser) => { href: string; label: string } | null
  adminOnly?: boolean
  routes: RouteObject[]
}

const clientModules = import.meta.glob<{ default: ClientPlugin }>(['/src/features/*/client.{ts,tsx}', '/src/project/client.{ts,tsx}'], { eager: true })
const areaName = (area: Area) => area.base === '/admin' ? 'admin' : 'app'
/** The enabled clients' hooks (start, session, offlineUser, logout), in order. */
const clients = clientHooks(clientModules, PROJECT)
/** The clients' `search` functions for the command palette. */
const finders = searchers(clientModules, PROJECT)
/** The sidebar groups the user sees in an area, from the enabled plugins' client.ts and the project's choices. */
const groupsOf = (area: Area, user: AuthUser) => navGroups(areaName(area), user, clientModules, PROJECT)
/** The "Bantuan" links (pages outside the SPA) the user sees in an area. */
const linksOf = (area: Area, user: AuthUser) => navLinks(areaName(area), user.role, clientModules, PROJECT)
/** The page the logo leads to: the area's home, or /app for everyone when the areas are combined. */
const homeOf = (area: Area) => COMBINED_AREAS ? '/app' : area.base

/** Notices a newer deploy. Off in development, where Vite reloads changed code itself, and when the commit is unknown. */
const updates = import.meta.env.DEV || BUILD.commit === 'unknown' ? null : updateWatcher(BUILD.commit, liveCommit)
const updateBanner = updates && <UpdateBanner watcher={updates} />

const inArea = (area: Area, path: string) => path === area.base || path.startsWith(area.base + '/')

const initials = (username: string) => username.slice(0, 2).toUpperCase()

/** The nav item whose path is the longest prefix of the current URL, so `/app/notes/new` still reads "Catatan". */
function useCurrentItem(area: Area, user: AuthUser | undefined) {
  const { pathname } = useLocation()
  return (user ? groupsOf(area, user) : []).flatMap(group => group.items)
    .filter((item) => pathname === item.path || pathname.startsWith(item.path + '/'))
    .sort((a, b) => b.path.length - a.path.length)[0]
}

/** Logs out through the clients' `logout` hooks, then leaves for /login. False when a hook kept the user signed in. */
async function signOut(user: AuthUser) {
  const done = await logoutThrough(clients, user, async () => { await request('/api/auth/logout', 'POST') })
  if (done) window.location.assign('/login')
  return done
}

function NavUser({ user, cross }: { user: AuthUser; cross: { href: string; label: string } | null | undefined }) {
  const { isMobile } = useSidebar()
  const [busy, setBusy] = useState(false)
  const name = user.display_name || user.username
  const { pathname } = useLocation()
  const profile = pathname.startsWith('/admin') ? '/admin/profile' : '/app/profile'
  async function logout() {
    if (busy) return
    setBusy(true)
    try {
      if (!await signOut(user)) setBusy(false)
    }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal keluar.'); setBusy(false) }
  }
  return <SidebarMenu><SidebarMenuItem>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
          <Avatar className="size-8 rounded-lg">{user.avatar_url && <AvatarImage src={user.avatar_url} alt="" referrerPolicy="no-referrer" />}<AvatarFallback className="rounded-lg">{initials(name)}</AvatarFallback></Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium">{name}</span><span className="truncate text-xs text-muted-foreground">{roleLabel(user.role)}</span></div>
          <ChevronsUpDown className="ml-auto size-4" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg" side={isMobile ? 'bottom' : 'right'} align="end" sideOffset={4}>
        <DropdownMenuLabel className="font-normal"><span className="block truncate text-sm font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{roleLabel(user.role)}</span></DropdownMenuLabel>
        <DropdownMenuSeparator />
        {cross && <DropdownMenuItem asChild><a href={cross.href}><ArrowLeftRight />{cross.label}</a></DropdownMenuItem>}
        <DropdownMenuItem asChild><Link to={profile}><UserRound />Profil saya</Link></DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><SunMoon />Tema</DropdownMenuSubTrigger>
          <DropdownMenuSubContent><ThemeRadioItems /></DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={busy} onSelect={(event) => { event.preventDefault(); void logout() }}><LogOut />{busy ? 'Keluar…' : 'Keluar'}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </SidebarMenuItem></SidebarMenu>
}

function Layout({ area, own: Own }: { area: Area; own: ComponentType<AreaLayoutProps> | null }) {
  const data = useLoaderData() as { user: AuthUser } | null
  const revalidator = useRevalidator()
  const current = useCurrentItem(area, data?.user)
  const title = useSiteTitle()
  if (!data) return null
  const outlet = <Outlet context={{ user: data.user, refresh: revalidator.revalidate } satisfies Workspace} />
  const palette = <CommandPalette area={areaName(area)} commands={commandList(areaName(area), data.user, clientModules, PROJECT)} search={finders} inArea={(path) => inArea(area, path)} />
  // A plugin's own layout for this area (`layout` in its client.ts) replaces the sidebar below.
  if (Own) return <><Own user={data.user} groups={groupsOf(area, data.user)} links={linksOf(area, data.user)} logout={() => signOut(data.user)} outlet={outlet} />{palette}{updateBanner}<Toaster /></>
  const cross = COMBINED_AREAS ? null : area.crossLink?.(data.user)
  const links = linksOf(area, data.user)
  return <SidebarProvider defaultOpen={sidebarOpen()}>
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu><SidebarMenuItem>
          <SidebarMenuButton size="lg" asChild>
            <Link to={homeOf(area)} reloadDocument={homeOf(area) !== area.base}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">{title.slice(0, 1)}</div>
              <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-semibold">{title}</span>{!COMBINED_AREAS && <span className="truncate text-xs text-muted-foreground">{area.label}</span>}</div>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem></SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {groupsOf(area, data.user).map((group) => <SidebarGroup key={group.label}>
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
          <SidebarMenu aria-label={`Navigasi ${group.label === 'Menu' ? area.label : group.label}`}>
            {group.items.map((item) => <SidebarMenuItem key={item.path}>
              <SidebarMenuButton asChild tooltip={item.label} isActive={current?.path === item.path}>
                {/* A page of the other area is in the other bundle: a full page load. */}
                {inArea(area, item.path)
                  ? <NavLink to={item.path} end={item.path === area.base}><item.icon />{item.label}</NavLink>
                  : <a href={item.path}><item.icon />{item.label}</a>}
              </SidebarMenuButton>
            </SidebarMenuItem>)}
          </SidebarMenu>
        </SidebarGroup>)}
        {links.length > 0 && <SidebarGroup>
          <SidebarGroupLabel>Bantuan</SidebarGroupLabel>
          <SidebarMenu aria-label="Bantuan">
            {links.map((link) => <SidebarMenuItem key={link.href}>
              <SidebarMenuButton asChild tooltip={link.label}>
                <a href={link.href} target="_blank" rel="noreferrer"><link.icon />{link.label}<ExternalLink className="ml-auto size-3.5 opacity-60" aria-label="(tab baru)" /></a>
              </SidebarMenuButton>
            </SidebarMenuItem>)}
          </SidebarMenu>
        </SidebarGroup>}
      </SidebarContent>
      <SidebarFooter><NavUser user={data.user} cross={cross} /></SidebarFooter>
      <SidebarRail />
    </Sidebar>
    <SidebarInset>
      <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
        <Breadcrumb><BreadcrumbList>
          <BreadcrumbItem className="hidden md:block">{area.label}</BreadcrumbItem>
          {current && <><BreadcrumbSeparator className="hidden md:block" /><BreadcrumbItem><BreadcrumbPage>{current.label}</BreadcrumbPage></BreadcrumbItem></>}
        </BreadcrumbList></Breadcrumb>
        {/* Plugins' and the project's top-bar components (`header` in their client.ts); they render inside the router. */}
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <PaletteButton />
          {headerSlots(areaName(area), clientModules, PROJECT).map((Slot, index) => <div key={index} className="min-w-0"><Slot /></div>)}
        </div>
      </header>
      <div className="w-full min-w-0 max-w-[1440px] p-5 pb-12 md:p-8">{outlet}</div>
    </SidebarInset>
    {palette}
    {updateBanner}
    <Toaster />
  </SidebarProvider>
}

/** The sidebar writes its open state to this cookie (see components/sidebar.tsx); default is open. */
const sidebarOpen = () => !/(?:^|; )sidebar_state=false/.test(document.cookie)

/** Shown while the first loader runs. Styled by the inline CSS of the server shell (src/index.tsx). */
function Loading() {
  return <div className="spa-loading" role="status"><span>Memuat…</span></div>
}

function LoadError() {
  const error = useRouteError()
  return <main className="mx-auto max-w-xl px-5 py-20"><Card><CardContent className="space-y-5"><h1 className="text-2xl font-semibold">Halaman belum bisa dimuat.</h1><Alert variant="destructive"><AlertDescription>{error instanceof Error ? error.message : 'Terjadi kesalahan.'}</AlertDescription></Alert><div className="flex flex-wrap gap-3"><Button onClick={() => window.location.reload()}>Coba lagi</Button><Button asChild variant="outline"><a href="/">Kembali ke situs</a></Button></div></CardContent></Card></main>
}

/**
 * Who is signed in, from `/api/auth/me`. The clients' `session` hooks see the answer. On a network error a client's
 * `offlineUser` may supply the user instead; the redirects below still apply to it.
 */
async function session(area: Area): Promise<{ setup: boolean; user: AuthUser | null }> {
  let me: { setup: boolean; user: AuthUser | null }
  try { me = await request('/api/auth/me') }
  catch (error) {
    if (!(error instanceof TypeError)) throw error // fetch throws TypeError only when the network fails
    for (const client of clients) {
      const user = await client.offlineUser?.(areaName(area))
      if (user) return { setup: false, user }
    }
    throw error
  }
  for (const client of clients) await client.session?.(me.user, areaName(area))
  return me
}

/**
 * Mounts one SPA area. The server already redirects unauthenticated, password-change, and
 * non-admin requests; the loader repeats those checks for client-side navigation after a session ends.
 */
export function mountArea(area: Area) {
  for (const client of clients) client.start?.(areaName(area))
  const own = areaLayout(areaName(area), clientModules, PROJECT)
  const router = createBrowserRouter([{
    // Generated route paths already include the area prefix (baseRoute), so the layout sits at the root.
    path: '/', element: <Layout area={area} own={own} />, errorElement: <LoadError />, hydrateFallbackElement: <Loading />,
    loader: async () => {
      const me = await session(area)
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
  if (updates) {
    watchForUpdates(updates)
    // Once a newer build is live, the next change of page loads it: the URL is already the new page's.
    // Query-only changes (a table's filters) do not count, so typing in a filter never reloads.
    let path = router.state.location.pathname
    router.subscribe((state) => {
      const next = state.location.pathname
      if (reloadOnNavigation(updates.ready(), path, next)) window.location.reload()
      path = next
    })
  }
  const root = document.getElementById('spa-root')!
  root.replaceChildren() // the server's loading indicator must not stay beside React's own (hydrateFallbackElement)
  createRoot(root).render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
}
