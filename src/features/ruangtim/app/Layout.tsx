/** @jsxImportSource react */
// The /app layout (`layout` in client.ts): a sidebar that lists rooms (favorites and recently opened), a bottom
// navigation on phones, and the top bar with search, notifications, and + Buat. Pengelolaan's pages (/admin) keep the
// starter's layout; links to them load the other bundle.
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Activity, BarChart3, Bell, Calendar, ChevronsUpDown, CircleCheckBig, Home, KeyRound, LayoutGrid, LogOut, Mail, Plus, Search, Star, SunMoon, User, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import type { AreaLayoutProps } from '@/ui/pages'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar } from '@/ui/components/sidebar'
import { ThemeRadioItems } from '@/ui/ThemeMenu'
import { cn } from '@/ui/utils'
import { can, ROLE_LABELS } from '../access'
import type { Me, RoomSummary } from '../contract'
import { InviteDialog } from './InviteDialog'
import { useMe } from './me'
import { QuickCreate } from './QuickCreate'
import { roomHref } from './RoomWorkspace'
import { CreateRoomDialog } from './Rooms'
import { PersonAvatar } from './people'

type Item = { to: string; label: string; icon: ComponentType; end?: boolean }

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

/** Favorite rooms, then up to five recently opened ones that are not favorites. */
function roomGroups(me: Me) {
  const byId = new Map(me.rooms.map(room => [room.id, room]))
  const favorites = me.prefs.favorites.map(id => byId.get(id)).filter((room): room is RoomSummary => !!room && !room.archived)
  const recent = me.prefs.recent.filter(id => !me.prefs.favorites.includes(id)).map(id => byId.get(id))
    .filter((room): room is RoomSummary => !!room && !room.archived).slice(0, 5)
  return { favorites, recent }
}

function NavItems({ items }: { items: Item[] }) {
  return <SidebarMenu>{items.map(item => <SidebarMenuItem key={item.to}>
    <SidebarMenuButton asChild tooltip={item.label}><NavLink to={item.to} end={item.end}><item.icon />{item.label}</NavLink></SidebarMenuButton>
  </SidebarMenuItem>)}</SidebarMenu>
}

function RoomItems({ rooms, starred }: { rooms: RoomSummary[]; starred: boolean }) {
  const { pathname } = useLocation()
  return <SidebarMenu>{rooms.map(room => <SidebarMenuItem key={room.id}>
    <SidebarMenuButton asChild tooltip={room.name} isActive={pathname.startsWith(`/app/ruang/${room.id}`)}>
      <Link to={roomHref(room)}>{starred ? <Star className="fill-current text-amber-500" /> : <span className="flex size-4 items-center justify-center text-[10px] font-bold text-muted-foreground">{room.name[0]}</span>}<span className="truncate">{room.name}</span></Link>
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
      <DropdownMenuItem asChild><Link to="/app/saya"><User />Profil saya</Link></DropdownMenuItem>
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

type Creating = 'task' | 'room' | 'invite' | null

/** + Buat: what I can create. Announcements, events, and documents come with their phases. */
function CreateMenu({ me, trigger, onCreate }: { me: Me; trigger: ReactNode; onCreate: (what: Exclude<Creating, null>) => void }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-56">
      <DropdownMenuLabel>Buat</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => onCreate('task')}><CircleCheckBig />Tugas<DropdownMenuShortcut>N</DropdownMenuShortcut></DropdownMenuItem>
      {can(me.role, 'room.create') && <DropdownMenuItem onSelect={() => onCreate('room')}><LayoutGrid />Ruang</DropdownMenuItem>}
      {can(me.role, 'company.invite') && <DropdownMenuItem onSelect={() => onCreate('invite')}><UserPlus />Undang orang</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>
}

function DesktopSidebar({ me, admin, logout }: { me: Me; admin: AreaLayoutProps['groups'][number] | undefined; logout: () => Promise<boolean> }) {
  const { favorites, recent } = roomGroups(me)
  return <Sidebar collapsible="icon">
    <SidebarHeader>
      <SidebarMenu><SidebarMenuItem>
        <SidebarMenuButton size="lg" asChild>
          <Link to="/app">
            <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">{me.company.name.slice(0, 1).toUpperCase()}</div>
            <span className="truncate font-semibold">{me.company.name}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem></SidebarMenu>
    </SidebarHeader>
    <SidebarContent>
      <SidebarGroup><NavItems items={MAIN} /></SidebarGroup>
      {favorites.length > 0 && <SidebarGroup><SidebarGroupLabel>Ruang favorit</SidebarGroupLabel><RoomItems rooms={favorites} starred /></SidebarGroup>}
      <SidebarGroup>
        {recent.length > 0 && <><SidebarGroupLabel>Terakhir dibuka</SidebarGroupLabel><RoomItems rooms={recent} starred={false} /></>}
        <NavItems items={[{ to: '/app/ruang', label: 'Semua ruang', icon: LayoutGrid, end: true }]} />
      </SidebarGroup>
      {can(me.role, 'report.others') && <SidebarGroup><SidebarGroupLabel>Untuk pemimpin</SidebarGroupLabel><NavItems items={LEADERS} /></SidebarGroup>}
      {admin && <SidebarGroup>
        <SidebarGroupLabel>Pengelolaan</SidebarGroupLabel>
        <SidebarMenu>{admin.items.map(item => <SidebarMenuItem key={item.path}>
          <SidebarMenuButton asChild tooltip={item.label}><a href={item.path}><item.icon />{item.label}</a></SidebarMenuButton>
        </SidebarMenuItem>)}</SidebarMenu>
      </SidebarGroup>}
    </SidebarContent>
    <SidebarFooter><SidebarMenu><SidebarMenuItem><AccountMenu me={me} logout={logout} /></SidebarMenuItem></SidebarMenu></SidebarFooter>
    <SidebarRail />
  </Sidebar>
}

/** Phones: Beranda, Ruang, +, Pesan, Saya. */
function BottomNav({ me, onCreate }: { me: Me; onCreate: (what: Exclude<Creating, null>) => void }) {
  const tab = 'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-muted-foreground aria-[current=page]:text-primary [&_svg]:size-5'
  return <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-20 flex border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
    <NavLink to="/app" end className={tab}><Home />Beranda</NavLink>
    <NavLink to="/app/ruang" className={tab}><LayoutGrid />Ruang</NavLink>
    <div className="flex flex-1 items-center justify-center">
      <CreateMenu me={me} onCreate={onCreate} trigger={<Button size="icon" className="size-11 rounded-full shadow" aria-label="Buat"><Plus className="size-5" /></Button>} />
    </div>
    <NavLink to="/app/pesan" className={tab}><Mail />Pesan</NavLink>
    <NavLink to="/app/saya" className={tab}><User />Saya</NavLink>
  </nav>
}

function TopBar({ me, logout, onCreate }: { me: Me; logout: () => Promise<boolean>; onCreate: (what: Exclude<Creating, null>) => void }) {
  const { isMobile } = useSidebar()
  return <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur md:px-4">
    {isMobile
      ? <Link to="/app" className="truncate font-semibold">{me.company.name}</Link>
      : <SidebarTrigger className="-ml-1" />}
    <div className="relative ml-auto w-full max-w-xs md:ml-2 md:max-w-sm">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" disabled placeholder="Cari apa saja… (segera)" aria-label="Cari" className="h-9 pl-8" />
    </div>
    <div className="flex items-center gap-1 md:ml-auto">
      <Button variant="ghost" size="icon" disabled aria-label="Notifikasi (segera)"><Bell /></Button>
      {!isMobile && <CreateMenu me={me} onCreate={onCreate} trigger={<Button size="sm"><Plus />Buat</Button>} />}
      {isMobile && <AccountMenu me={me} logout={logout} compact />}
    </div>
  </header>
}

export default function Layout({ groups, logout, outlet }: AreaLayoutProps) {
  const { data: me, error } = useMe()
  const [creating, setCreating] = useState<Creating>(null)
  // N opens Quick create (tasks), from anywhere but a text field.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (event.key !== 'n' || event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"][data-state="open"]')) return
      event.preventDefault()
      setCreating('task')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const close = (open: boolean) => { if (!open) setCreating(null) }

  if (error) return <main className="mx-auto max-w-xl px-5 py-20"><Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert></main>
  if (!me) return <div className="spa-loading" role="status"><span>Memuat…</span></div>
  const admin = groups.find(group => group.label === 'Pengelolaan')
  return <SidebarProvider defaultOpen={sidebarOpen()}>
    <DesktopSidebar me={me} admin={admin} logout={logout} />
    <SidebarInset className="min-w-0">
      <TopBar me={me} logout={logout} onCreate={setCreating} />
      <div className={cn('w-full min-w-0 max-w-[1440px] p-4 pb-24 md:p-8 md:pb-12')}>{outlet}</div>
    </SidebarInset>
    <BottomNav me={me} onCreate={setCreating} />
    <InviteDialog me={me} open={creating === 'invite'} onOpenChange={close} />
    <QuickCreate me={me} open={creating === 'task'} onOpenChange={close} />
    <CreateRoomDialog me={me} open={creating === 'room'} onOpenChange={close} />
  </SidebarProvider>
}
