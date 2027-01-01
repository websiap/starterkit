/** @jsxImportSource react */
import { useEffect, useState, type ComponentType } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ArrowLeftRight, ChevronsUpDown, Ellipsis, ExternalLink, LogOut, SunMoon, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, NavLink, Outlet, useLocation, useMatches, RouterProvider, useLoaderData, useRevalidator, useRouteError, type RouteObject } from 'react-router-dom'
import { usePublicSettings, useSiteTitle } from '@/ui/site'
import { brandOf } from '@/features/brand/brand'
import { BrandLogo } from '@/features/brand/Logo'
import type { AuthUser } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/ui/components/avatar'
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/ui/components/breadcrumb'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Separator } from '@/ui/components/separator'
import { inLink, Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar } from '@/ui/components/sidebar'
import { Toaster } from '@/ui/components/sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { queryClient, request, type Workspace } from '@/ui/shared'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/ui/components/drawer'
import { THEME_OPTIONS, ThemeRadioItems } from '@/ui/ThemeMenu'
import { setTheme, useTheme, type Theme } from '@/ui/theme'
import { cn } from '@/ui/utils'
import { COMBINED_AREAS, PROJECT, roleLabel } from '@/app.config'
import { CommandPalette, PaletteButton } from '@/ui/command/CommandPalette'
import { commandList, searchers } from '@/ui/command/commands'
import { BUILD } from '@/server/build'
import { liveCommit, reloadOnNavigation, updateWatcher, watchForUpdates } from '@/ui/update'
import { UpdateBanner } from '@/ui/UpdateBanner'
import { clientModules, clients } from '@/ui/clients'
import { accountRoleLabel, areaLayout, areaLink, currentNavItem, focusPage, isNotFoundRoute, sidebarHeader, type SidebarHeaderProps, headerSlots, logoutThrough, mobileNavSplit, navGroups, navLinks, otherAreaRoutes, type AreaLayoutProps, type NavGroup, type NavItem } from '@/ui/pages'
import { t } from '@/locale'

type Area = {
  /** URL prefix and label, e.g. `/app` and `Aplikasi`. */
  base: '/app' | '/admin'
  label: string
  /** Full-page link to the other SPA, shown when the user may open it. */
  crossLink?: (user: AuthUser) => { href: string; label: string } | null
  adminOnly?: boolean
  routes: RouteObject[]
}

const areaName = (area: Area) => area.base === '/admin' ? 'admin' : 'app'
const accountItems = clients.flatMap(client => client.account ? [client.account] : [])
/** The clients' `search` functions for the command palette. */
const finders = searchers(clientModules, PROJECT)
/** The sidebar groups the user sees in an area, from the enabled plugins' client.ts and the project's choices. */
const groupsOf = (area: Area, user: AuthUser) => navGroups(areaName(area), user, clientModules, PROJECT)
/** The "Bantuan" links (pages outside the SPA) the user sees in an area. */
const linksOf = (area: Area, user: AuthUser) => navLinks(areaName(area), user.role, clientModules, PROJECT)
/** The page the logo leads to: the area's home, or /app for everyone when the areas are combined. */
/** The name of the user's role: a client's `roleLabel`, else ProjectConfig `roleLabels`. */
const roleOf = (user: AuthUser) => accountRoleLabel(clients, user, roleLabel(user.role))
const homeOf = (area: Area) => COMBINED_AREAS ? '/app' : area.base

/** Notices a newer deploy. Off in development, where Vite reloads changed code itself, and when the commit is unknown. */
const updates = import.meta.env.DEV || BUILD.commit === 'unknown' ? null : updateWatcher(BUILD.commit, liveCommit)
const updateBanner = updates && <UpdateBanner watcher={updates} />

const inArea = (area: Area, path: string) => path === area.base || path.startsWith(area.base + '/')

const initials = (username: string) => username.slice(0, 2).toUpperCase()

const isProfilePath = (pathname: string) => pathname === '/admin/profile' || pathname === '/app/profile'

/** The nav item whose path is the longest prefix of the current URL, so `/app/notes/new` still reads "Catatan". None on 404 pages. */
function useCurrentItem(area: Area, user: AuthUser | undefined, notFound: boolean) {
  const { pathname } = useLocation()
  return currentNavItem(pathname, user ? groupsOf(area, user) : [], notFound)
}

/** Logs out through the clients' `logout` hooks, then leaves for /login. False when a hook kept the user signed in. */
async function signOut(user: AuthUser) {
  const done = await logoutThrough(clients, user, async () => { await request('/api/auth/logout', 'POST') })
  if (done) window.location.assign('/login')
  return done
}

/** Logging out from a menu: `busy` while it runs, and a toast when the server refuses. */
function useLogout(user: AuthUser) {
  const [busy, setBusy] = useState(false)
  async function logout() {
    if (busy) return
    setBusy(true)
    try {
      if (!await signOut(user)) setBusy(false)
    }
    catch (error) { toast.error(error instanceof Error ? error.message : t('Gagal keluar.')); setBusy(false) }
  }
  return { busy, logout }
}

function NavUser({ user, cross }: { user: AuthUser; cross: { href: string; label: string } | null | undefined }) {
  const { isMobile } = useSidebar()
  const { busy, logout } = useLogout(user)
  const name = user.display_name || user.username
  const { pathname } = useLocation()
  const profile = pathname.startsWith('/admin') ? '/admin/profile' : '/app/profile'
  return <SidebarMenu><SidebarMenuItem>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
          <Avatar className="size-8 rounded-lg">{user.avatar_url && <AvatarImage src={user.avatar_url} alt="" referrerPolicy="no-referrer" />}<AvatarFallback className="rounded-lg">{initials(name)}</AvatarFallback></Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium">{name}</span><span className="truncate text-xs text-muted-foreground">{roleOf(user)}</span></div>
          <ChevronsUpDown className="ml-auto size-4" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg" side={isMobile ? 'bottom' : 'right'} align="end" sideOffset={4}>
        <DropdownMenuLabel className="font-normal"><span className="block truncate text-sm font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{roleOf(user)}</span></DropdownMenuLabel>
        <DropdownMenuSeparator />
        {cross && <DropdownMenuItem asChild><a href={cross.href}><ArrowLeftRight />{cross.label}</a></DropdownMenuItem>}
        <DropdownMenuItem asChild><Link to={profile}><UserRound />{t('Profil saya')}</Link></DropdownMenuItem>
        {accountItems.map((Item, index) => <Item key={index} variant="menu" />)}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><SunMoon />{t('Tema')}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent><ThemeRadioItems /></DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={busy} onSelect={(event) => { event.preventDefault(); void logout() }}><LogOut />{busy ? t('Keluar…') : t('Keluar')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </SidebarMenuItem></SidebarMenu>
}

/**
 * The bottom bar of a phone (`mobileNav` in ProjectConfig): the primary entries as buttons, and "Lainnya", which opens a
 * drawer with the other entries, the help links, and the account (profile, theme, sign out). Hidden from `md` up.
 */
function MobileNav({ area, user, groups, links, cross, notFound }: { area: Area; user: AuthUser; groups: NavGroup[]; links: ReturnType<typeof linksOf>; cross: { href: string; label: string } | null | undefined; notFound: boolean }) {
  const { tabs, more } = mobileNavSplit(groups, PROJECT.mobileNav?.primary ?? [])
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { theme } = useTheme()
  const { busy, logout } = useLogout(user)
  const name = user.display_name || user.username
  const profile = pathname.startsWith('/admin') ? '/admin/profile' : '/app/profile'
  useEffect(() => setOpen(false), [pathname])
  const tab = 'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-muted-foreground select-none'
  const row = 'flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-sm select-none hover:bg-accent'
  // A button of the bar shows the entry's short label, if it has one; the full label stays its accessible name.
  const entry = (item: NavItem, className: string, activeClass: string, short = false) => {
    const label = short ? item.shortLabel ?? item.label : item.label
    const named = label === item.label ? {} : { 'aria-label': item.label }
    const content = <><item.icon className="size-5 shrink-0" /><span className="max-w-full truncate">{label}</span></>
    // A page of the other area is in the other bundle: a full page load. On 404 pages, use Link so no item gets aria-current.
    if (!inArea(area, item.href)) return <a href={item.href} className={className} {...named}>{content}</a>
    return notFound
      ? <Link to={item.href} className={className} {...named}>{content}</Link>
      : <NavLink to={item.href} end={item.href === area.base} className={({ isActive }) => cn(className, isActive && activeClass)} {...named}>{content}</NavLink>
  }
  return <>
    <nav aria-label={t('Navigasi utama')} className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
        {tabs.map((item) => <li key={item.path}>{entry(item, tab, 'text-primary', true)}</li>)}
        <li>
          <button type="button" aria-haspopup="dialog" aria-expanded={open} className={cn(tab, open && 'text-primary')} onClick={() => setOpen(true)}><Ellipsis className="size-5" />{t('Lainnya')}</button>
        </li>
      </ul>
    </nav>
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerContent>
        <DrawerHeader><DrawerTitle>{t('Lainnya')}</DrawerTitle><DrawerDescription className="sr-only">{t('Menu lain dan akun')}</DrawerDescription></DrawerHeader>
        {/* Choosing a link closes the drawer, the current page's too (the effect above sees only a change of page). */}
        <div className="space-y-4 overflow-y-auto overscroll-contain px-2 pb-[max(1rem,env(safe-area-inset-bottom))]" onClick={(event) => { if (inLink(event.target)) setOpen(false) }}>
          {more.map((group) => <section key={group.label}>
            <h3 className="px-3 pb-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
            <ul>{group.items.map((item) => <li key={item.path}>{entry(item, row, 'bg-accent font-medium')}</li>)}</ul>
          </section>)}
          {links.length > 0 && <section>
            <h3 className="px-3 pb-1 text-xs font-medium text-muted-foreground">{t('Bantuan')}</h3>
            <ul>{links.map((link) => <li key={link.href}><a className={row} href={link.href} target="_blank" rel="noreferrer"><link.icon className="size-5 shrink-0" /><span className="truncate">{link.label}</span><ExternalLink className="ml-auto size-3.5 opacity-60" aria-label={`(${t('tab baru')})`} /></a></li>)}</ul>
          </section>}
          <section className="border-t pt-3">
            <p className="px-3 pb-2"><span className="block truncate text-sm font-medium">{name}</span><span className="block truncate text-xs text-muted-foreground">{roleOf(user)}</span></p>
            <ul>
              {cross && <li><a className={row} href={cross.href}><ArrowLeftRight className="size-5 shrink-0" />{cross.label}</a></li>}
              <li><Link className={row} to={profile}><UserRound className="size-5 shrink-0" />{t('Profil saya')}</Link></li>
              {accountItems.map((Item, index) => <li key={index}><Item variant="drawer" className={row} /></li>)}
              <li className="flex items-center gap-3 px-3 py-1">
                <SunMoon className="size-5 shrink-0" aria-hidden="true" />
                <div role="radiogroup" aria-label={t('Tema')} className="grid flex-1 grid-cols-3 gap-1 rounded-md bg-muted p-1">
                  {THEME_OPTIONS.map(({ value, label, icon: Icon }) => <button key={value} type="button" role="radio" aria-checked={theme === value} className="flex min-h-9 items-center justify-center gap-1 rounded text-xs aria-checked:bg-background aria-checked:shadow-sm" onClick={() => setTheme(value as Theme)}><Icon className="size-3.5" />{label}</button>)}
                </div>
              </li>
              <li><button type="button" className={row} disabled={busy} onClick={() => void logout()}><LogOut className="size-5 shrink-0" />{busy ? t('Keluar…') : t('Keluar')}</button></li>
            </ul>
          </section>
        </div>
      </DrawerContent>
    </Drawer>
  </>
}

function Layout({ area, own: Own, head: Head }: { area: Area; own: ComponentType<AreaLayoutProps> | null; head: ComponentType<SidebarHeaderProps> | null }) {
  const data = useLoaderData() as { user: AuthUser } | null
  const revalidator = useRevalidator()
  const notFound = isNotFoundRoute(useMatches())
  const current = useCurrentItem(area, data?.user, notFound)
  const title = useSiteTitle()
  const brand = brandOf(usePublicSettings())
  const { pathname } = useLocation()
  const focus = focusPage(areaName(area), pathname, clientModules, PROJECT)
  // The user's sidebar choice (kept in a cookie), and whether they opened it by hand on a focus page.
  const [chosen, setChosen] = useState(sidebarOpen)
  const [peek, setPeek] = useState(false)
  useEffect(() => setPeek(false), [focus])
  if (!data) return null
  const outlet = <Outlet context={{ user: data.user, refresh: revalidator.revalidate, roleLabel: roleOf(data.user) } satisfies Workspace} />
  const palette = <CommandPalette area={areaName(area)} commands={commandList(areaName(area), data.user, clientModules, PROJECT)} search={finders} inArea={(path) => inArea(area, path)} />
  // A plugin's own layout for this area (`layout` in its client.ts) replaces the sidebar below.
  if (Own) return <><Own user={data.user} groups={groupsOf(area, data.user)} links={linksOf(area, data.user)} logout={() => signOut(data.user)} outlet={outlet} />{palette}{updateBanner}<Toaster /></>
  const cross = areaLink(area.crossLink?.(data.user), PROJECT)
  const links = linksOf(area, data.user)
  const groups = groupsOf(area, data.user)
  const mobileNav = Boolean(PROJECT.mobileNav)
  const brandLink = <SidebarMenu><SidebarMenuItem>
    <SidebarMenuButton size="lg" asChild>
      <Link to={homeOf(area)} reloadDocument={homeOf(area) !== area.base}>
        {/* With a logo, the letter tile shows only in the collapsed sidebar, where a wide logo does not fit. */}
        <div className={cn('flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground', brand.logo && 'hidden group-data-[collapsible=icon]:flex')}>{title.slice(0, 1)}</div>
        {brand.logo && <BrandLogo logo={brand.logo} alt={brand.display === 'logo' ? title : ''} className="h-8 w-auto min-w-0 max-w-full shrink object-contain object-left group-data-[collapsible=icon]:hidden" />}
        {!(brand.logo && brand.display === 'logo') && <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-semibold">{title}</span>{!COMBINED_AREAS && <span className="truncate text-xs text-muted-foreground">{area.label}</span>}</div>}
      </Link>
    </SidebarMenuButton>
  </SidebarMenuItem></SidebarMenu>
  const changeOpen = (open: boolean) => {
    if (!focus) { setChosen(open); return }
    setPeek(open)
    // The provider stores every change; a peek on a focus page must not replace the user's choice.
    queueMicrotask(() => { document.cookie = `sidebar_state=${chosen}; path=/; max-age=${60 * 60 * 24 * 7}` })
  }
  return <SidebarProvider open={focus ? peek : chosen} onOpenChange={changeOpen}>
    <Sidebar collapsible="icon">
      <SidebarHeader>
        {/* A client's `sidebarHeader` (a workspace switcher) replaces the brand link and may keep it. */}
        {Head ? <Head user={data.user} brand={brandLink} /> : brandLink}
      </SidebarHeader>
      <SidebarContent>
        {groups.map((group) => <SidebarGroup key={group.label}>
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
          <SidebarMenu aria-label={t('Navigasi {group}', { group: group.label === t('Menu') ? area.label : group.label })}>
            {group.items.map((item) => <SidebarMenuItem key={item.path}>
              <SidebarMenuButton asChild tooltip={item.label} isActive={current?.path === item.path}>
                {/* A page of the other area is in the other bundle: a full page load. On 404 pages, use Link so no item gets aria-current. */}
                {!inArea(area, item.href)
                  ? <a href={item.href}><item.icon />{item.label}</a>
                  : notFound
                    ? <Link to={item.href}><item.icon />{item.label}</Link>
                    : <NavLink to={item.href} end={item.href === area.base}><item.icon />{item.label}</NavLink>}
              </SidebarMenuButton>
            </SidebarMenuItem>)}
          </SidebarMenu>
        </SidebarGroup>)}
        {links.length > 0 && <SidebarGroup>
          <SidebarGroupLabel>{t('Bantuan')}</SidebarGroupLabel>
          <SidebarMenu aria-label={t('Bantuan')}>
            {links.map((link) => <SidebarMenuItem key={link.href}>
              <SidebarMenuButton asChild tooltip={link.label}>
                <a href={link.href} target="_blank" rel="noreferrer"><link.icon />{link.label}<ExternalLink className="ml-auto size-3.5 opacity-60" aria-label={`(${t('tab baru')})`} /></a>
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
        <SidebarTrigger className={cn('-ml-1', mobileNav && 'max-md:hidden')} />
        <Separator orientation="vertical" className={cn('mr-2 data-[orientation=vertical]:h-4', mobileNav && 'max-md:hidden')} />
        {!focus && <Breadcrumb><BreadcrumbList>
          <BreadcrumbItem className="hidden md:block">{area.label}</BreadcrumbItem>
          {(current?.label ?? (isProfilePath(pathname) ? t('Profil saya') : null)) && <><BreadcrumbSeparator className="hidden md:block" /><BreadcrumbItem><BreadcrumbPage>{current?.label ?? t('Profil saya')}</BreadcrumbPage></BreadcrumbItem></>}
        </BreadcrumbList></Breadcrumb>}
        {/* Plugins' and the project's top-bar components (`header` in their client.ts); they render inside the router. */}
        <div className="ml-auto flex min-w-0 items-center gap-2">
          {!focus && <PaletteButton />}
          {headerSlots(areaName(area), clientModules, PROJECT).map((Slot, index) => <div key={index} className="min-w-0"><Slot /></div>)}
        </div>
      </header>
      <div className={cn('w-full min-w-0 max-w-[1440px] p-5 pb-12 md:p-8', mobileNav && 'pb-28 md:pb-12')}>{outlet}</div>
    </SidebarInset>
    {mobileNav && <MobileNav area={area} user={data.user} groups={groups} links={links} cross={cross} notFound={notFound} />}
    {palette}
    {updateBanner}
    <Toaster />
  </SidebarProvider>
}

/** The sidebar writes its open state to this cookie (see components/sidebar.tsx); default is open. */
const sidebarOpen = () => !/(?:^|; )sidebar_state=false/.test(document.cookie)

/** Shown while the first loader runs. Styled by the inline CSS of the server shell (src/index.tsx). */
function Loading() {
  return <div className="spa-loading" role="status"><span>{t('Memuat…')}</span></div>
}

/**
 * A page of the other area, reached by a router link, `navigate`, or `<Navigate>`: the URL is already the page's, so a
 * reload opens it in its own bundle. The page left behind is unmounted by now, its unsaved-changes guard included.
 */
function LoadPage() {
  useEffect(() => window.location.reload(), [])
  return <Loading />
}

function LoadError() {
  const error = useRouteError()
  return <main className="mx-auto max-w-xl px-5 py-20"><Card><CardContent className="space-y-5"><h1 className="text-2xl font-semibold">{t('Halaman belum bisa dimuat.')}</h1><Alert variant="destructive"><AlertDescription>{error instanceof Error ? error.message : t('Terjadi kesalahan.')}</AlertDescription></Alert><div className="flex flex-wrap gap-3"><Button onClick={() => window.location.reload()}>{t('Coba lagi')}</Button><Button asChild variant="outline"><a href="/">{t('Kembali ke situs')}</a></Button></div></CardContent></Card></main>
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
  const head = sidebarHeader(areaName(area), clientModules, PROJECT)
  const router = createBrowserRouter([{
    // Generated route paths already include the area prefix (baseRoute), so the layout sits at the root.
    path: '/', element: <Layout area={area} own={own} head={head} />, errorElement: <LoadError />, hydrateFallbackElement: <Loading />,
    loader: async () => {
      const me = await session(area)
      const redirect = me.setup ? '/setup'
        : !me.user ? `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`
        : me.user.must_change_password ? '/password'
        : area.adminOnly && me.user.role !== 'admin' ? '/app'
        : null
      if (redirect) { window.location.assign(redirect); return null }
      return { user: me.user! }
    },
    children: area.routes,
  }, ...otherAreaRoutes(areaName(area), window.location.pathname, LoadPage)])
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
