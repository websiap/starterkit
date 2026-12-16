/** @jsxImportSource react */
// The frame of every room page (SPEC "Room workspace"): the header (favorite star, kind, members with "Tambah anggota",
// Akses, Pengaturan) and one tab per enabled feature. Pages render their feature inside it.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigation, useParams, useSearchParams } from 'react-router-dom'
import { Archive, CalendarDays, Check, CircleCheckBig, FileText, LayoutDashboard, Megaphone, MessageSquare, MessagesSquare, Search, Settings, ShieldCheck, Star, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { cn } from '@/ui/utils'
import { can, OVERRIDE_ROLES, ROLE_LABELS, roleRank, type Action, type CompanyRole, type OverrideRole } from '../access'
import { ROOM_KIND_LABELS, type Feature, type Me, type Room, type RoomSummary } from '../contract'
import { FEATURE_LABELS, FEATURE_PATHS } from '../contract-tasks'
import { useUnread } from './comm'
import { Tip } from './feedback'
import { InviteDialog } from './InviteDialog'
import { useMe, usePrefs } from './me'
import { PersonAvatar } from './people'
import { ROOM_STYLES } from './styles'
import { act, roomKey, usePeople, useRoom } from './tasks'
import { useContinuity } from './continuity'
import { CardLoading } from './CardLoading'
import { warmCard } from './warm'

export const FEATURE_ICONS: Record<Feature, typeof Star> = {
  summary: LayoutDashboard, tasks: CircleCheckBig, chat: MessageSquare, posts: Megaphone, events: CalendarDays, checkins: MessagesSquare, docs: FileText,
}

/** The link that opens a room on its default tab. */
export const roomHref = (room: Pick<RoomSummary, 'id' | 'defaultTab'>) => `/app/ruang/${room.id}${FEATURE_PATHS[room.defaultTab]}`

/** The room id of the current page. */
export const useRoomId = () => Number(useParams().roomId)

export function RoomTile({ room, className }: { room: Pick<RoomSummary, 'name' | 'color'>; className?: string }) {
  return <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg font-semibold', ROOM_STYLES[room.color] ?? ROOM_STYLES.green, className)}>
    {room.name.slice(0, 1).toUpperCase()}
  </div>
}

const ACCESS_LINES: [Action, string][] = [
  ['item.create', 'Membuat tugas, pengumuman, jadwal, dan dokumen'],
  ['item.edit', 'Mengubah dan mengarsipkan semua tugas di ruang ini'],
  ['list.manage', 'Membuat, mengganti nama, dan mengarsipkan list'],
  ['room.members', 'Menambah dan mengeluarkan anggota ruang'],
  ['room.manage', 'Mengubah pengaturan ruang'],
  ['secret.seeAll', 'Melihat tugas rahasia yang bukan miliknya'],
]

function AccessPanel({ room }: { room: Room }) {
  return <Popover>
    <PopoverTrigger asChild><Button variant="ghost" size="sm" aria-label="Akses" title="Akses"><ShieldCheck /><span className="hidden lg:inline">Akses</span></Button></PopoverTrigger>
    <PopoverContent align="end" className="w-80 space-y-3">
      <div>
        <p className="text-sm font-medium">Peranmu di ruang ini: {ROLE_LABELS[room.myRole]}</p>
        <p className="text-xs text-muted-foreground">Peran di ruang bisa berbeda dari peran di perusahaan.</p>
      </div>
      <ul className="space-y-1.5 text-sm">{ACCESS_LINES.map(([action, label]) => {
        const allowed = can(room.myRole, action)
        return <li key={action} className={cn('flex gap-2', !allowed && 'text-muted-foreground')}>
          {allowed ? <Check className="mt-0.5 size-4 shrink-0 text-success" /> : <X className="mt-0.5 size-4 shrink-0" />}{label}
        </li>
      })}
        {!can(room.myRole, 'item.edit') && <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />Mengubah tugas yang kamu buat atau kamu ikuti</li>}
      </ul>
    </PopoverContent>
  </Popover>
}

/** The room roles `actor` may give (never above their own). */
export const givableRoles = (actor: CompanyRole): OverrideRole[] => OVERRIDE_ROLES.filter(role => roleRank(role) <= roleRank(actor))

/** "Tambah anggota": people of the company who are not in the room yet. */
export function AddMembersDialog({ room, me, open, onOpenChange }: { room: Room; me: Me; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: people = [] } = usePeople()
  const [chosen, setChosen] = useState<number[]>([])
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<'company' | OverrideRole>('company')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [inviting, setInviting] = useState(false)
  const inRoom = useMemo(() => new Set(room.members.map(member => member.id)), [room.members])
  const candidates = people.filter(person => !inRoom.has(person.id) && person.fullName.toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => { if (open) { setChosen([]); setQuery(''); setRole('company') } }, [open])

  async function save() {
    if (pending.current || !chosen.length) return
    pending.current = true
    setBusy(true)
    const result = await act<{ added: number }>(`${roomKey(room.id)}/members`, 'POST', { userIds: chosen, role: role === 'company' ? null : role })
    pending.current = false
    setBusy(false)
    if (result) { toast.success(`${result.added} orang ditambahkan ke ${room.name}.`); onOpenChange(false) }
  }
  return <>
    <Dialog open={open} onOpenChange={next => { if (!pending.current) onOpenChange(next) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Tambah anggota ke {room.name}</DialogTitle>
          <DialogDescription>Orang yang sudah bergabung di perusahaan. Orang baru diundang dulu.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input disabled={busy} value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari nama…" className="pl-8" aria-label="Cari nama" />
        </div>
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {candidates.length === 0 && <li className="py-4 text-center text-sm text-muted-foreground">Semua orang sudah ada di ruang ini.</li>}
          {candidates.map(person => <li key={person.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-accent">
              <Checkbox disabled={busy} checked={chosen.includes(person.id)} onCheckedChange={on => setChosen(list => on ? [...list, person.id] : list.filter(id => id !== person.id))} />
              <PersonAvatar id={person.id} name={person.fullName} className="size-7" />
              <span className="flex-1 truncate text-sm">{person.fullName}</span>
              <span className="text-xs text-muted-foreground">{ROLE_LABELS[person.role]}</span>
            </label>
          </li>)}
        </ul>
        <div className="space-y-1.5">
          <Label htmlFor="room-role">Peran di ruang ini</Label>
          <Select disabled={busy} value={role} onValueChange={value => setRole(value as typeof role)}>
            <SelectTrigger id="room-role" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="company">Sama dengan peran di perusahaan</SelectItem>
              {givableRoles(room.myRole).map(option => <SelectItem key={option} value={option}>{ROLE_LABELS[option]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {can(me.role, 'company.invite') ? <Button disabled={busy} variant="ghost" onClick={() => { onOpenChange(false); setInviting(true) }}><UserPlus />Undang orang baru</Button> : <span />}
          <Button disabled={!chosen.length || busy} onClick={() => void save()}>{busy ? 'Menambahkan…' : `Tambahkan${chosen.length ? ` (${chosen.length})` : ''}`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <InviteDialog me={me} open={inviting} onOpenChange={setInviting} roomId={room.id} />
  </>
}

export function RoomWorkspace({ children, wide = false }: { children: (room: Room, me: Me) => ReactNode; wide?: boolean }) {
  const roomId = useRoomId()
  const { data: me } = useMe()
  const { data: room, error } = useRoom(roomId)
  const save = usePrefs()
  const unread = useUnread()
  const [adding, setAdding] = useState(false)
  const { pathname } = useLocation()
  const { location: pending } = useNavigation()
  const [params, setParams] = useSearchParams()
  const loadingCard = pathname.endsWith('/tugas') ? Number(params.get('kartu')) || null : null
  useEffect(() => { if (loadingCard) warmCard(loadingCard, true) }, [loadingCard])
  const tabs = useRef<HTMLElement>(null)
  useContinuity(tabs, `workspace-${roomId}-${pathname}`, !!room && !!me, !pathname.endsWith('/tugas'))
  // Keep the active phone tab visible without scrolling the restored board back to its header.
  useEffect(() => {
    const host = tabs.current
    const current = host?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!host || !current) return
    const frame = host.getBoundingClientRect()
    const tab = current.getBoundingClientRect()
    if (tab.left < frame.left) host.scrollLeft += tab.left - frame.left
    else if (tab.right > frame.right) host.scrollLeft += tab.right - frame.right
  }, [pathname, room?.id])
  // Remember the room for "Terakhir dibuka" in the sidebar.
  useEffect(() => { if (room && me && me.prefs.recent[0] !== room.id && navigator.onLine) void save({ opened: room.id }).catch(() => {}) }, [room?.id, me?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !room) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!room || !me) return <><div className="h-40" role="status" aria-label="Memuat" />{loadingCard && <CardLoading onClose={() => setParams(current => { const next = new URLSearchParams(current); next.delete('kartu'); return next })} />}</>
  const favorite = me.prefs.favorites.includes(room.id)
  async function toggleFavorite() {
    try { await save({ favorite: { roomId: room!.id, on: !favorite } }) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') }
  }
  const base = `/app/ruang/${room.id}`
  const manage = can(room.myRole, 'room.manage')
  const summary = pathname === base || pathname === `${base}/`
  return <div className="space-y-4">
    {room.archived && <Alert>
      <Archive className="size-4" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        Ruang ini diarsipkan: isinya hanya bisa dibaca.
        {manage && <Button size="sm" variant="outline" onClick={() => void act(roomKey(room.id), 'PATCH', { archived: false }, 'Ruang dipulihkan.')}>Pulihkan ruang</Button>}
      </AlertDescription>
    </Alert>}
    <header className="flex items-center gap-2">
      <RoomTile room={room} className="size-7 rounded-md text-xs" />
      <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight">{room.name}</h1>
      <Button variant="ghost" size="icon" className="size-7 shrink-0" aria-pressed={favorite} aria-label={favorite ? 'Hapus dari favorit' : 'Jadikan favorit'} onClick={() => void toggleFavorite()}>
        <Star className={favorite ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground'} />
      </Button>
      <Badge variant="secondary" className="hidden shrink-0 sm:inline-flex">{ROOM_KIND_LABELS[room.kind]}</Badge>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <div className="mr-1 hidden -space-x-2 sm:flex" aria-label={`${room.members.length} anggota`}>
          {room.members.slice(0, 5).map(member => <PersonAvatar key={member.id} id={member.id} name={member.fullName} className="size-6 text-[10px] ring-2 ring-background" />)}
          {room.members.length > 5 && <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-medium ring-2 ring-background">+{room.members.length - 5}</span>}
        </div>
        {can(room.myRole, 'room.members') && !room.archived && <Button variant="ghost" size="sm" aria-label="Tambah anggota" title="Tambah anggota" onClick={() => setAdding(true)}><UserPlus /><span className="hidden lg:inline">Tambah anggota</span></Button>}
        <AccessPanel room={room} />
        {manage && <Button asChild variant="ghost" size="icon" className="size-8"><Link to={`${base}/pengaturan`} aria-label="Pengaturan ruang" title="Pengaturan ruang"><Settings /></Link></Button>}
      </div>
    </header>
    {summary && room.description && <p className="-mt-2 text-sm text-muted-foreground">{room.description}</p>}
    {summary && <Tip id="welcome" title={`Selamat datang di ${me.company.name}`} action="Mengerti">
      <ol className="list-decimal space-y-1 pl-5">
        <li>Kerjakan di Tugas, bukan di chat: semua orang tahu siapa mengerjakan apa.</li>
        <li>Tanya di komentar tempat pekerjaannya, supaya jawabannya tidak tenggelam.</li>
        <li>Beri tanda jempol sebagai tanda sudah membaca.</li>
      </ol>
    </Tip>}
    <nav ref={tabs} data-continuity-key="tabs" aria-label="Fitur ruang" className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 [scrollbar-width:none] md:mx-0 md:px-0">
      {room.features.map(feature => {
        const Icon = FEATURE_ICONS[feature]
        return <NavLink key={feature} to={`${base}${FEATURE_PATHS[feature]}`} end={feature === 'summary'}
          className={({ isActive, isPending }) => cn('-mb-px flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground active:bg-accent',
            (pending ? isPending : isActive) && 'border-primary font-medium text-foreground')}>
          <Icon className="size-4" />{FEATURE_LABELS[feature]}
          {((feature === 'chat' && unread.rooms.has(room.id)) || (feature === 'posts' && unread.posts.has(room.id))) && <span className="size-2 rounded-full bg-primary" aria-label="Ada yang baru" />}
        </NavLink>
      })}
    </nav>
    {children(room, me)}
    <AddMembersDialog room={room} me={me} open={adding} onOpenChange={setAdding} />
  </div>
}
