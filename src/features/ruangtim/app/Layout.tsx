/** @jsxImportSource react */
// The layout of both areas (`layout` in client.ts): a sidebar that lists rooms (favorites and recently opened), a
// bottom navigation on phones, and the top bar with search, notifications, and + Buat. /app and /admin are two bundles
// with this one layout; links between them load the other bundle (nav.tsx).
import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Activity, BarChart3, Calendar, ChevronsUpDown, CircleCheckBig, CloudOff, FileText, Home, KeyRound, LayoutGrid, LogOut, Mail, Megaphone, Plus, Search, Star, SunMoon, User, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import type { AreaLayoutProps } from '@/ui/pages'
import { openPalette } from '@/ui/command/CommandPalette'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar } from '@/ui/components/sidebar'
import { ThemeRadioItems } from '@/ui/ThemeMenu'
import { cn } from '@/ui/utils'
import { can, ROLE_LABELS } from '../access'
import { LIMITS, type Me, type RoomSummary } from '../contract'
import { useUnread } from './comm'
import { NewDocDialog } from './docs/NewDocDialog'
import { InviteDialog } from './InviteDialog'
import { WorkspaceContext } from './WorkspaceContext'
import { NotificationBell } from './Notifications'
import { useLive, useLiveStatus, type LiveStatus } from './live'
import { useMe } from './me'
import { isDown, offlineEnabled, subscribeDown } from './offline'
import { QuickCreate } from './QuickCreate'
import { steadyOrder } from './recent'
import { roomHref } from './RoomWorkspace'
import { CreateRoomDialog } from './Rooms'
import { PersonAvatar } from './people'
import { AppLink, AppNavLink, useWarmNavigation } from './nav'
import { SampleBadge } from './SampleMark'

type Item = { to: string; label: string; icon: ComponentType; end?: boolean; badge?: number }

/** Whether `to` is the page shown (or, without `end`, a parent of it). */
const isCurrent = (pathname: string, to: string, end = false) => end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`)

const PostDialog = lazy(() => import('./posts/PostDialog'))
const EventDialog = lazy(() => import('./events/EventDialog'))

const MAIN: Item[] = [
  { to: '/app', label: 'Beranda', icon: Home, end: true },
  { to: '/app/tugas-saya', label: 'Tugas Saya', icon: CircleCheckBig },
  { to: '/app/pesan', label: 'Pesan', icon: Mail },
  { to: '/app/jadwal', label: 'Jadwal Saya', icon: Calendar },
]
const LEADERS: Item[] = [
  { to: '/app/laporan', label: 'Laporan', icon: BarChart3 },
  { to: '/app/aktivitas', label: 'Aktivitas', icon: Activity },
]

const sidebarOpen = () => !/(?:^|; )sidebar_state=false/.test(document.cookie)

/** The recent rooms as last shown. Kept until the page loads again, so a clicked room stays where it is. */
let shownRecent: { userId: number; ids: number[] } = { userId: 0, ids: [] }

/** Favorite rooms, then the recently opened ones that are not favorites. */
function roomGroups(me: Me) {
  const byId = new Map(me.rooms.map(room => [room.id, room]))
  const favorites = me.prefs.favorites.map(id => byId.get(id)).filter((room): room is RoomSummary => !!room && !room.archived)
  const open = me.prefs.recent.filter(id => !me.prefs.favorites.includes(id) && byId.get(id)?.archived === false)
  const ids = steadyOrder(shownRecent.userId === me.id ? shownRecent.ids : [], open, LIMITS.recentRoomsShown)
  shownRecent = { userId: me.id, ids }
  const recent = ids.map(id => byId.get(id)!)
  return { favorites, recent }
}

const Badge = ({ count }: { count: number }) => count > 0
  ? <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-medium text-primary-foreground">{count > 99 ? '99+' : count}</span>
  : null

function NavItems({ items }: { items: Item[] }) {
  const { pathname } = useLocation()
  return <SidebarMenu>{items.map(item => <SidebarMenuItem key={item.to}>
    <SidebarMenuButton asChild tooltip={item.label} isActive={isCurrent(pathname, item.to, item.end)}><AppNavLink to={item.to} end={item.end}><item.icon />{item.label}<Badge count={item.badge ?? 0} /></AppNavLink></SidebarMenuButton>
  </SidebarMenuItem>)}</SidebarMenu>
}

function RoomItems({ rooms, starred }: { rooms: RoomSummary[]; starred: boolean }) {
  const { pathname } = useLocation()
  const unread = useUnread().rooms
  return <SidebarMenu>{rooms.map(room => <SidebarMenuItem key={room.id}>
    <SidebarMenuButton asChild tooltip={room.name} isActive={pathname.startsWith(`/app/ruang/${room.id}`)}>
      <AppLink to={roomHref(room)}>{starred ? <Star className="fill-current text-amber-500" /> : <span className="flex size-4 items-center justify-center text-[10px] font-bold text-muted-foreground">{room.name[0]}</span>}<span className="truncate">{room.name}</span>
        {unread.has(room.id) && <span className="ml-auto size-2 shrink-0 rounded-full bg-primary" aria-label="Ada pesan baru" />}</AppLink>
    </SidebarMenuButton>
  </SidebarMenuItem>)}</SidebarMenu>
}

function AccountMenu({ me, logout, compact = false }: { me: Me; logout: () => Promise<boolean>; compact?: boolean }) {
  const [busy, setBusy] = useState(false)
  async function leave() {
    if (busy) return
    setBusy(true)
    try { if (!await logout()) setBusy(false) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal keluar.'); setBusy(false) }
  }
  const trigger = compact
    ? <Button variant="ghost" size="icon" className="rounded-full" aria-label="Akun"><PersonAvatar id={me.id} name={me.fullName} /></Button>
    : <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
      <PersonAvatar id={me.id} name={me.fullName} className="rounded-lg" />
      <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium">{me.fullName}</span><span className="truncate text-xs text-muted-foreground">{ROLE_LABELS[me.role]}</span></div>
      <ChevronsUpDown className="ml-auto size-4" />
    </SidebarMenuButton>
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <DropdownMenuContent className="min-w-56" align="end" side={compact ? 'bottom' : 'right'}>
      <DropdownMenuLabel className="font-normal"><span className="block truncate font-medium">{me.fullName}</span><span className="block truncate text-xs text-muted-foreground">{me.email}</span></DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild><AppLink to="/app/saya"><User />Profil saya</AppLink></DropdownMenuItem>
      <DropdownMenuItem asChild><a href="/password"><KeyRound />Ganti kata sandi</a></DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger><SunMoon />Tema</DropdownMenuSubTrigger>
        <DropdownMenuSubContent><ThemeRadioItems /></DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={busy} onSelect={event => { event.preventDefault(); void leave() }}><LogOut />{busy ? 'Keluar…' : 'Keluar'}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

export type Creating = 'task' | 'post' | 'doc' | 'event' | 'room' | 'invite' | null

/** + Buat: what I can create. */
function CreateMenu({ me, trigger, onCreate }: { me: Me; trigger: ReactNode; onCreate: (what: Exclude<Creating, null>) => void }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56">
      <DropdownMenuLabel>Buat</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => onCreate('task')}><CircleCheckBig />Tugas<DropdownMenuShortcut>N</DropdownMenuShortcut></DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onCreate('post')}><Megaphone />Pengumuman</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onCreate('event')}><Calendar />Jadwal</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onCreate('doc')}><FileText />Dokumen</DropdownMenuItem>
      {(can(me.role, 'room.create') || can(me.role, 'company.invite')) && <DropdownMenuSeparator />}
      {can(me.role, 'room.create') && <DropdownMenuItem onSelect={() => onCreate('room')}><LayoutGrid />Ruang</DropdownMenuItem>}
      {can(me.role, 'company.invite') && <DropdownMenuItem onSelect={() => onCreate('invite')}><UserPlus />Undang orang</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>
}

type Group = AreaLayoutProps['groups'][number]

function DesktopSidebar({ me, admin, extra, logout }: { me: Me; admin: Group | undefined; extra: Item[]; logout: () => Promise<boolean> }) {
  const { favorites, recent } = roomGroups(me)
  const unread = useUnread()
  const main = MAIN.map(item => item.to === '/app/pesan' ? { ...item, badge: unread.direct } : item)
  return <Sidebar collapsible="icon">
    <SidebarHeader>
      <SidebarMenu><SidebarMenuItem>
        <SidebarMenuButton size="lg" asChild>
          <AppLink to="/app">
            <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">{me.company.name.slice(0, 1).toUpperCase()}</div>
            <span className="truncate font-semibold">{me.company.name}</span>
          </AppLink>
        </SidebarMenuButton>
      </SidebarMenuItem></SidebarMenu>
    </SidebarHeader>
    <SidebarContent>
      <SidebarGroup><NavItems items={main} /></SidebarGroup>
      {favorites.length > 0 && <SidebarGroup><SidebarGroupLabel>Ruang favorit</SidebarGroupLabel><RoomItems rooms={favorites} starred /></SidebarGroup>}
      <SidebarGroup>
        {recent.length > 0 && <><SidebarGroupLabel>Terakhir dibuka</SidebarGroupLabel><RoomItems rooms={recent} starred={false} /></>}
        <NavItems items={[{ to: '/app/ruang', label: 'Semua ruang', icon: LayoutGrid, end: true }]} />
      </SidebarGroup>
      {can(me.role, 'report.others') && <SidebarGroup><SidebarGroupLabel>Untuk pemimpin</SidebarGroupLabel><NavItems items={LEADERS} /></SidebarGroup>}
      {extra.length > 0 && <SidebarGroup><SidebarGroupLabel>Lainnya</SidebarGroupLabel><NavItems items={extra} /></SidebarGroup>}
      {admin && <SidebarGroup>
        <SidebarGroupLabel>Pengelolaan</SidebarGroupLabel>
        <NavItems items={admin.items.map(item => ({ to: item.href, label: item.label, icon: item.icon }))} />
      </SidebarGroup>}
    </SidebarContent>
    <SidebarFooter><SidebarMenu><SidebarMenuItem><AccountMenu me={me} logout={logout} /></SidebarMenuItem></SidebarMenu></SidebarFooter>
    <SidebarRail />
  </Sidebar>
}

/** Phones: Beranda, Ruang, +, Pesan, Saya. */
function BottomNav({ me, onCreate }: { me: Me; onCreate: (what: Exclude<Creating, null>) => void }) {
  const tab = 'relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-muted-foreground aria-[current=page]:text-primary [&_svg]:size-5'
  const direct = useUnread().direct
  return <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-20 flex border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
    <AppNavLink to="/app" end className={tab}><Home />Beranda</AppNavLink>
    <AppNavLink to="/app/ruang" className={tab}><LayoutGrid />Ruang</AppNavLink>
    <div className="flex flex-1 items-center justify-center">
      <CreateMenu me={me} onCreate={onCreate} trigger={<Button size="icon" className="size-11 rounded-full shadow" aria-label="Buat"><Plus className="size-5" /></Button>} />
    </div>
    <AppNavLink to="/app/pesan" className={tab}><Mail />Pesan{direct > 0 && <span className="absolute top-1 left-1/2 ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{direct > 99 ? '99+' : direct}</span>}</AppNavLink>
    <AppNavLink to="/app/saya" className={tab}><User />Saya</AppNavLink>
  </nav>
}

const LIVE_LABELS: Record<LiveStatus, string> = {
  connecting: 'Menghubungkan pembaruan langsung…',
  online: 'Terhubung: perubahan muncul langsung',
  offline: 'Koneksi langsung terputus, mencoba lagi…',
  ended: 'Sesi berakhir. Muat ulang halaman untuk masuk lagi.',
}

/** The socket's state: a small dot beside the bell (green when live). */
function LiveDot() {
  const status = useLiveStatus()
  return <span role="status" title={LIVE_LABELS[status]} aria-label={LIVE_LABELS[status]} className="flex size-6 items-center justify-center">
    <span className={cn('size-2 rounded-full', status === 'online' ? 'bg-emerald-500' : status === 'connecting' ? 'animate-pulse bg-amber-400' : 'bg-destructive')} />
  </span>
}

function TopBar({ me, logout, onCreate }: { me: Me; logout: () => Promise<boolean>; onCreate: (what: Exclude<Creating, null>) => void }) {
  const { isMobile } = useSidebar()
  return <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur md:px-4">
    {isMobile
      ? <AppLink to="/app" className="min-w-0 flex-1 truncate font-semibold">{me.company.name}</AppLink>
      : <SidebarTrigger className="-ml-1" />}
    <button type="button" onClick={openPalette} aria-label="Cari (/ atau Ctrl/⌘+K)"
      className="flex size-9 shrink-0 items-center justify-center gap-2 rounded-md border bg-muted/40 text-sm text-muted-foreground transition-colors hover:bg-muted md:h-8 md:w-auto md:min-w-0 md:flex-1 md:max-w-sm md:justify-start md:px-2.5">
      <Search className="size-4 shrink-0" /><span className="hidden truncate md:inline">Cari atau jalankan perintah…</span>
      <kbd className="ml-auto hidden rounded border bg-background px-1.5 font-sans text-[11px] md:inline">⌘K</kbd>
    </button>
    <div className="flex items-center gap-1 md:ml-auto">
      <SampleBadge me={me} />
      <LiveDot />
      <NotificationBell />
      {!isMobile && <CreateMenu me={me} onCreate={onCreate} trigger={<Button size="sm"><Plus />Buat</Button>} />}
      {isMobile && <AccountMenu me={me} logout={logout} compact />}
    </div>
  </header>
}

const subscribeNetwork = (listener: () => void) => {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener) }
}

/** Without a connection: what is shown is the last copy, and changes wait for the connection (nothing is queued). */
function OfflineBanner() {
  const online = useSyncExternalStore(subscribeNetwork, () => navigator.onLine)
  const down = useSyncExternalStore(subscribeDown, isDown)
  if (online && !down) return null
  return <div role="status" className="flex items-start gap-2 border-b bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
    <CloudOff className="mt-0.5 size-4 shrink-0" />
    <span>{online ? 'Server tidak bisa dihubungi.' : 'Kamu sedang offline.'} {offlineEnabled()
      ? 'Yang tampil adalah salinan terakhir di perangkat ini; perubahan baru bisa dikirim setelah tersambung lagi.'
      : 'Perubahan baru bisa dikirim setelah tersambung lagi.'}</span>
  </div>
}

export default function Layout({ user, groups, logout, outlet }: AreaLayoutProps) {
  const { data: me, error } = useMe()
  const [creating, setCreating] = useState<Creating>(null)
  useWarmNavigation(!!me)
  useLive(!!me)
  // N opens Quick create (tasks) and / the command palette, from anywhere but a text field; the palette's commands
  // ask for a create dialog with a `ruangtim:create` event (client.ts).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if ((event.key !== 'n' && event.key !== '/') || event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"][data-state="open"]')) return
      event.preventDefault()
      if (event.key === '/') openPalette()
      else setCreating('task')
    }
    const onCreate = (event: Event) => setCreating((event as CustomEvent<Exclude<Creating, null>>).detail)
    window.addEventListener('keydown', onKey)
    window.addEventListener('ruangtim:create', onCreate)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('ruangtim:create', onCreate) }
  }, [])
  const close = (open: boolean) => { if (!open) setCreating(null) }

  if (error && !me) return <main className="mx-auto max-w-xl px-5 py-20"><Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert></main>
  if (!me) return <div className="spa-loading" role="status"><span>Memuat…</span></div>
  const admin = groups.find(group => group.label === 'Pengelolaan')
  // Pages of other plugins (Koneksi MCP) that this sidebar does not place itself.
  const known = new Set([...MAIN, ...LEADERS].map(item => item.to).concat('/app/ruang'))
  const extra = groups.filter(group => group !== admin).flatMap(group => group.items)
    .filter(item => !known.has(item.path)).map(item => ({ to: item.href, label: item.label, icon: item.icon }))
  return <SidebarProvider defaultOpen={sidebarOpen()} data-ruangtim="">
    <style>{`
      body:has([data-ruangtim]) :is([role=menu], [data-slot=popover-content]) { animation-duration: 120ms; }
      [data-ruangtim] [data-card-id] { transition: background-color 150ms, box-shadow 150ms; }
      @keyframes rt-pending-dot { 0%, 8% { opacity: 0; } 18%, 82% { opacity: 1; } 92%, 100% { opacity: 0; } }
      .rt-pending-dots > span { opacity: 0; animation: rt-pending-dot 1.3s infinite; }
      .rt-pending-dots > span:nth-child(2) { animation-delay: 0.18s; }
      .rt-pending-dots > span:nth-child(3) { animation-delay: 0.36s; }
      @media (prefers-reduced-motion: reduce) {
        body:has([data-ruangtim]) :is(*, *::before, *::after) { animation-duration: 0s !important; transition-duration: 0s !important; scroll-behavior: auto !important; }
        .rt-pending-dots > span { animation: none !important; opacity: 1; }
      }
    `}</style>
    <DesktopSidebar me={me} admin={admin} extra={extra} logout={logout} />
    <SidebarInset className="min-w-0">
      <TopBar me={me} logout={logout} onCreate={setCreating} />
      <OfflineBanner />
      <div className={cn('w-full min-w-0 max-w-[1440px] p-4 pb-24 md:p-8 md:pb-12')}>{outlet}</div>
    </SidebarInset>
    <BottomNav me={me} onCreate={setCreating} />
    <WorkspaceContext user={user}><InviteDialog me={me} open={creating === 'invite'} onOpenChange={close} /></WorkspaceContext>
    <QuickCreate me={me} open={creating === 'task'} onOpenChange={close} onSwitch={setCreating} />
    <Suspense fallback={<div role="status" className="fixed inset-x-0 top-16 z-50 mx-auto w-fit rounded-lg border bg-background px-4 py-2 text-sm shadow-sm">Menyiapkan formulir…</div>}>
      {creating === 'post' && <PostDialog me={me} open onOpenChange={close} />}
      {creating === 'event' && <EventDialog me={me} open onOpenChange={close} />}
    </Suspense>
    <NewDocDialog me={me} open={creating === 'doc'} onOpenChange={close} />
    <CreateRoomDialog me={me} open={creating === 'room'} onOpenChange={close} />
  </SidebarProvider>
}
