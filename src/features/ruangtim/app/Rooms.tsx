/** @jsxImportSource react */
// Semua ruang (SPEC "Ruang"): tabs Semua / HQ / Tim / Proyek / Arsip, search, sort, favorite stars, and "Buat ruang"
// (name, kind, description, members, template); the new room opens at once.
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { LayoutGrid, Plus, Search, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { can } from '../access'
import { ROOM_KIND_LABELS, type Me, type RoomKind } from '../contract'
import { TEMPLATES, type RoomCard, type TemplateId } from '../contract-tasks'
import { useMe, usePrefs } from './me'
import { PersonAvatar } from './people'
import { roomHref, RoomTile } from './RoomWorkspace'
import { usePeople } from './tasks'
import { useCreateRequest } from './Creates'
import { useAppNavigate } from './nav'

type Filter = 'all' | RoomKind | 'archived'
type Sort = 'az' | 'za' | 'newest' | 'oldest' | 'updated'
const SORTS: Record<Sort, { label: string; compare: (a: RoomCard, b: RoomCard) => number }> = {
  az: { label: 'A–Z', compare: (a, b) => a.name.localeCompare(b.name, 'id') },
  za: { label: 'Z–A', compare: (a, b) => b.name.localeCompare(a.name, 'id') },
  newest: { label: 'Terbaru dibuat', compare: (a, b) => b.createdAt - a.createdAt },
  oldest: { label: 'Terlama dibuat', compare: (a, b) => a.createdAt - b.createdAt },
  updated: { label: 'Terakhir diperbarui', compare: (a, b) => b.updatedAt - a.updatedAt },
}

export function CreateRoomDialog({ me, open, onOpenChange }: { me: Me; open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useAppNavigate()
  const { data: people = [] } = usePeople()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'team' | 'project'>('project')
  const [description, setDescription] = useState('')
  const [template, setTemplate] = useState<TemplateId>('daily')
  const [members, setMembers] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const createRoom = useCreateRequest()
  function close(next: boolean) {
    if (pending.current) return
    onOpenChange(next)
    if (!next) { setName(''); setDescription(''); setMembers([]); setTemplate('daily'); setKind('project') }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current || !name.trim()) return
    pending.current = true
    setBusy(true)
    const created = await createRoom('/api/ruangtim/rooms', { name, kind, description, template, memberIds: members })
    pending.current = false
    setBusy(false)
    if (created) { toast.success(`${name} dibuat.`); close(false); navigate(`/app/ruang/${created.id}/tugas`) }
  }
  const others = people.filter(person => person.id !== me.id)
  return <Dialog open={open} onOpenChange={close}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle>Buat ruang</DialogTitle><DialogDescription>Satu ruang untuk satu tim atau satu proyek: tugas, chat, dan dokumennya di satu tempat.</DialogDescription></DialogHeader>
      <form id="create-room" onSubmit={submit} aria-busy={busy}><fieldset disabled={busy} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="new-room-name">Nama</Label><Input id="new-room-name" value={name} onChange={event => setName(event.target.value)} maxLength={80} required autoFocus placeholder="Renovasi Rumah Bu Sari" /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>Jenis</Label>
            <Tabs value={kind} onValueChange={value => setKind(value as 'team' | 'project')}><TabsList className="w-full"><TabsTrigger value="project">Proyek</TabsTrigger><TabsTrigger value="team">Tim</TabsTrigger></TabsList></Tabs>
          </div>
          <div className="space-y-1.5"><Label htmlFor="new-room-template">Papan tugas</Label>
            <Select value={template} onValueChange={value => setTemplate(value as TemplateId)}>
              <SelectTrigger id="new-room-template" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(TEMPLATES) as TemplateId[]).map(id => <SelectItem key={id} value={id}>{TEMPLATES[id].label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{TEMPLATES[template].lists.length ? TEMPLATES[template].lists.map(([list]) => list).join(' → ') : TEMPLATES[template].description}</p>
        <div className="space-y-1.5"><Label htmlFor="new-room-description">Deskripsi <span className="font-normal text-muted-foreground">(boleh kosong)</span></Label>
          <Textarea id="new-room-description" value={description} onChange={event => setDescription(event.target.value)} maxLength={500} rows={2} />
        </div>
        {others.length > 0 && <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Anggota</legend>
          <ul className="max-h-44 space-y-0.5 overflow-y-auto rounded-md border p-1">{others.map(person => <li key={person.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent">
              <Checkbox checked={members.includes(person.id)} onCheckedChange={on => setMembers(list => on ? [...list, person.id] : list.filter(id => id !== person.id))} />
              <PersonAvatar id={person.id} name={person.fullName} className="size-6" />{person.fullName}
            </label>
          </li>)}</ul>
          <p className="text-xs text-muted-foreground">Kamu otomatis jadi anggota. Orang lain bisa ditambahkan nanti.</p>
        </fieldset>}
      </fieldset></form>
      <DialogFooter><Button type="submit" form="create-room" disabled={!name.trim() || busy}>{busy ? 'Membuat…' : 'Buat ruang'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

export default function Rooms() {
  const { data: me } = useMe()
  const { data: rooms } = useQuery<RoomCard[]>({ queryKey: ['/api/ruangtim/rooms'] })
  const save = usePrefs()
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('az')
  const [creating, setCreating] = useState(false)
  const shown = useMemo(() => (rooms ?? [])
    .filter(room => filter === 'archived' ? room.archived : !room.archived && (filter === 'all' || room.kind === filter))
    .filter(room => room.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (filter === 'all' && sort === 'az' ? Number(b.kind === 'hq') - Number(a.kind === 'hq') : 0) || SORTS[sort].compare(a, b)), [rooms, filter, q, sort])
  if (!me) return null
  const creator = can(me.role, 'room.create')
  async function toggleFavorite(room: RoomCard) {
    const on = !me!.prefs.favorites.includes(room.id)
    try { await save({ favorite: { roomId: room.id, on } }) } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
  }
  return <div className="space-y-5">
    <PageHeader title="Semua ruang" description="Ruang tempat tim bekerja: tugas, chat, pengumuman, dan dokumen."
      actions={creator && <Button onClick={() => setCreating(true)}><Plus />Buat ruang</Button>} />
    <div className="flex flex-wrap items-center gap-2">
      <div className="max-w-full overflow-x-auto"><Tabs value={filter} onValueChange={value => setFilter(value as Filter)}>
        <TabsList>
          <TabsTrigger value="all">Semua</TabsTrigger><TabsTrigger value="hq">HQ</TabsTrigger><TabsTrigger value="team">Tim</TabsTrigger>
          <TabsTrigger value="project">Proyek</TabsTrigger><TabsTrigger value="archived">Arsip</TabsTrigger>
        </TabsList>
      </Tabs></div>
      <div className="relative min-w-48 flex-1 sm:max-w-xs">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={event => setQ(event.target.value)} placeholder="Cari ruang…" className="h-9 pl-8" aria-label="Cari ruang" />
      </div>
      <Select value={sort} onValueChange={value => setSort(value as Sort)}>
        <SelectTrigger className="h-9 w-48" aria-label="Urutkan"><SelectValue /></SelectTrigger>
        <SelectContent>{(Object.keys(SORTS) as Sort[]).map(key => <SelectItem key={key} value={key}>{SORTS[key].label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    {rooms && shown.length === 0
      ? <EmptyState icon={LayoutGrid} title={q ? 'Tidak ada ruang yang cocok' : filter === 'archived' ? 'Tidak ada ruang yang diarsipkan' : 'Belum ada ruang di sini'}
        description={creator ? 'Contoh: satu ruang per divisi ("Tim Desain") atau per klien ("Renovasi Rumah Bu Sari").' : 'Ruang muncul di sini setelah kamu ditambahkan oleh pengelolanya.'}
        action={creator && !q && filter !== 'archived' ? <Button onClick={() => setCreating(true)}><Plus />Buat ruang</Button> : undefined} />
      : <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map(room => {
        const favorite = me.prefs.favorites.includes(room.id)
        return <Card key={room.id} className="relative h-full gap-0 py-0 transition-colors hover:bg-accent/40">
          <Link to={roomHref(room)} className="absolute inset-0 rounded-xl focus-visible:outline-2 focus-visible:outline-ring" aria-label={`Buka ${room.name}`} />
          <CardContent className="flex h-full flex-col gap-3 py-4">
            <div className="flex items-start gap-3">
              <RoomTile room={room} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate font-medium">{room.name}</p>
                <div className="flex flex-wrap gap-1"><Badge variant="secondary">{ROOM_KIND_LABELS[room.kind]}</Badge>{!room.member && <Badge variant="outline">Bukan anggota</Badge>}</div>
              </div>
              <Button variant="ghost" size="icon" className="relative z-10 -mt-1 -mr-2 size-8" aria-pressed={favorite} aria-label={favorite ? `Hapus ${room.name} dari favorit` : `Jadikan ${room.name} favorit`} onClick={() => void toggleFavorite(room)}>
                <Star className={cn(favorite && 'fill-amber-500 text-amber-500')} />
              </Button>
            </div>
            {room.description && <p className="line-clamp-2 text-sm text-muted-foreground">{room.description}</p>}
            <div className="mt-auto flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="flex -space-x-1.5">{room.members.map(member => <PersonAvatar key={member.id} id={member.id} name={member.fullName} className="size-6 ring-2 ring-card" />)}
                {room.memberCount > room.members.length && <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] ring-2 ring-card">+{room.memberCount - room.members.length}</span>}</span>
              <span>{room.openCards} tugas terbuka</span>
            </div>
          </CardContent>
        </Card>
      })}</div>}
    <CreateRoomDialog me={me} open={creating} onOpenChange={setCreating} />
  </div>
}
