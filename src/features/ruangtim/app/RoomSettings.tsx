/** @jsxImportSource react */
// Pengaturan ruang: name, description, color; which features have tabs and which opens first; members and their room
// roles; archive. Leaving a room is for everyone.
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Archive, LogOut, UserMinus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import { can, canRemoveFromRoom, canSetRoomRole, ROLE_LABELS, type OverrideRole } from '../access'
import { FEATURES, type Feature, type Me, type Room } from '../contract'
import { DEFAULT_TABS, FEATURE_LABELS, ROOM_COLORS, type DefaultTab, type RoomColor } from '../contract-tasks'
import { SensitiveDialog, undoToast } from './feedback'
import { PersonAvatar } from './people'
import { RoomLabels } from './RoomLabels'
import { AddMembersDialog, FEATURE_ICONS, givableRoles, RoomTile, RoomWorkspace } from './RoomWorkspace'
import { ROOM_STYLES } from './styles'
import { act, roomKey } from './tasks'

function General({ room }: { room: Room }) {
  const [name, setName] = useState(room.name)
  const [description, setDescription] = useState(room.description)
  const [color, setColor] = useState(room.color as RoomColor)
  useEffect(() => { setName(room.name); setDescription(room.description); setColor(room.color as RoomColor) }, [room.name, room.description, room.color])
  const dirty = name !== room.name || description !== room.description || color !== room.color
  async function save(event: FormEvent) {
    event.preventDefault()
    await act(roomKey(room.id), 'PATCH', { name, description, color }, 'Ruang disimpan.')
  }
  return <Card>
    <CardHeader><CardTitle>Umum</CardTitle></CardHeader>
    <CardContent>
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-center gap-3">
          <RoomTile room={{ name: name || room.name, color }} />
          <div className="flex-1 space-y-1.5"><Label htmlFor="room-name">Nama</Label><Input id="room-name" value={name} onChange={event => setName(event.target.value)} maxLength={80} required /></div>
        </div>
        <div className="space-y-1.5"><Label htmlFor="room-description">Deskripsi</Label><Textarea id="room-description" value={description} onChange={event => setDescription(event.target.value)} maxLength={500} rows={2} placeholder="Untuk apa ruang ini?" /></div>
        <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Warna</legend>
          <div className="flex flex-wrap gap-2">{ROOM_COLORS.map(option => <button key={option} type="button" aria-label={option} aria-pressed={color === option} onClick={() => setColor(option)}
            className={cn('size-7 rounded-full', ROOM_STYLES[option], color === option && 'ring-2 ring-ring ring-offset-2 ring-offset-background')} />)}</div>
        </fieldset>
        <Button type="submit" disabled={!dirty || !name.trim()}>Simpan</Button>
      </form>
    </CardContent>
  </Card>
}

function Features({ room }: { room: Room }) {
  const [features, setFeatures] = useState<Feature[]>(room.features)
  const [tab, setTab] = useState<DefaultTab>(room.defaultTab)
  useEffect(() => { setFeatures(room.features); setTab(room.defaultTab) }, [room.features, room.defaultTab])
  const tabs = DEFAULT_TABS.filter(option => features.includes(option))
  const dirty = JSON.stringify(features) !== JSON.stringify(room.features) || tab !== room.defaultTab
  return <Card>
    <CardHeader><CardTitle>Fitur</CardTitle><CardDescription>Setiap fitur yang aktif punya tab sendiri. Matikan yang tidak dipakai tim ini.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2">{FEATURES.map(feature => {
        const Icon = FEATURE_ICONS[feature]
        return <label key={feature} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
          <Checkbox checked={features.includes(feature)} onCheckedChange={on => setFeatures(current => on ? FEATURES.filter(f => current.includes(f) || f === feature) : current.filter(f => f !== feature))} />
          <Icon className="size-4 text-muted-foreground" />{FEATURE_LABELS[feature]}
        </label>
      })}</div>
      <div className="space-y-1.5">
        <Label htmlFor="default-tab">Tab yang dibuka pertama</Label>
        <Select value={tabs.includes(tab) ? tab : ''} onValueChange={value => setTab(value as DefaultTab)}>
          <SelectTrigger id="default-tab" className="w-full sm:w-64"><SelectValue placeholder="Pilih tab" /></SelectTrigger>
          <SelectContent>{tabs.map(option => <SelectItem key={option} value={option}>{FEATURE_LABELS[option]}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <Button disabled={!dirty || !features.length} onClick={() => void act(roomKey(room.id), 'PATCH', { features, ...(tabs.includes(tab) ? { defaultTab: tab } : {}) }, 'Fitur disimpan.')}>Simpan</Button>
    </CardContent>
  </Card>
}

function Members({ room, me }: { room: Room; me: Me }) {
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Room['members'][number] | null>(null)
  const actor = { id: me.id, role: room.myRole }
  const manage = can(room.myRole, 'room.members') && !room.archived
  async function setRole(member: Room['members'][number], value: string) {
    await act(`${roomKey(room.id)}/members/${member.id}`, 'PATCH', { role: value === 'company' ? null : value }, `Peran ${member.fullName} diubah.`)
  }
  return <Card>
    <CardHeader className="flex flex-row items-start justify-between gap-2">
      <div className="space-y-1.5"><CardTitle>Anggota ({room.members.length})</CardTitle><CardDescription>Peran di ruang bisa menaikkan atau menurunkan peran perusahaan, kecuali Super User dan Administrator.</CardDescription></div>
      {manage && <Button size="sm" variant="outline" onClick={() => setAdding(true)}><UserPlus />Tambah</Button>}
    </CardHeader>
    <CardContent>
      <ul className="divide-y">{room.members.map(member => {
        const editable = manage && canSetRoomRole(actor, { id: member.id, company: member.companyRole, current: member.role }, null)
        const removable = manage && member.id !== me.id && room.kind !== 'hq' && canRemoveFromRoom(actor, { id: member.id, current: member.role })
        return <li key={member.id} className="flex flex-wrap items-center gap-3 py-2">
          <PersonAvatar id={member.id} name={member.fullName} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{member.fullName}{member.id === me.id && ' (kamu)'}</p>
            <p className="text-xs text-muted-foreground">Di perusahaan: {ROLE_LABELS[member.companyRole]}</p>
          </div>
          {editable
            ? <Select value={member.roomRole ?? 'company'} onValueChange={value => void setRole(member, value)}>
              <SelectTrigger className="h-8 w-48 text-sm" aria-label={`Peran ${member.fullName} di ruang ini`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="company">Ikut perusahaan ({ROLE_LABELS[member.companyRole]})</SelectItem>
                {givableRoles(room.myRole).map((role: OverrideRole) => <SelectItem key={role} value={role}>{ROLE_LABELS[role]}</SelectItem>)}
              </SelectContent>
            </Select>
            : <span className="text-sm text-muted-foreground">{ROLE_LABELS[member.role]}</span>}
          {removable && <Button variant="ghost" size="icon" className="size-8" aria-label={`Keluarkan ${member.fullName}`} onClick={() => setRemoving(member)}><UserMinus /></Button>}
        </li>
      })}</ul>
    </CardContent>
    <AddMembersDialog room={room} me={me} open={adding} onOpenChange={setAdding} />
    <SensitiveDialog open={!!removing} onOpenChange={open => { if (!open) setRemoving(null) }} title={`Keluarkan ${removing?.fullName}?`} destructive action="Keluarkan dari ruang"
      effect={`${removing?.fullName} tidak lagi melihat ${room.name} dan isinya. Yang sudah ditulisnya tetap ada.`}
      onConfirm={async () => { if (removing) await act(`${roomKey(room.id)}/members/${removing.id}`, 'DELETE', undefined, `${removing.fullName} dikeluarkan.`); setRemoving(null) }} />
  </Card>
}

function Danger({ room, me }: { room: Room; me: Me }) {
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)
  const manage = can(room.myRole, 'room.manage')
  async function archive() {
    if (await act(roomKey(room.id), 'PATCH', { archived: true })) undoToast(`${room.name} diarsipkan.`, () => act(roomKey(room.id), 'PATCH', { archived: false }))
  }
  if (room.kind === 'hq') return null
  return <Card className="border-destructive/40">
    <CardHeader><CardTitle>Zona bahaya</CardTitle></CardHeader>
    <CardContent className="flex flex-wrap gap-2">
      {manage && (room.archived
        ? <Button variant="outline" onClick={() => void act(roomKey(room.id), 'PATCH', { archived: false }, 'Ruang dipulihkan.')}>Pulihkan ruang</Button>
        : <Button variant="outline" onClick={() => void archive()}><Archive />Arsipkan ruang</Button>)}
      {room.member && <Button variant="outline" onClick={() => setLeaving(true)}><LogOut />Keluar dari ruang</Button>}
    </CardContent>
    <SensitiveDialog open={leaving} onOpenChange={setLeaving} title={`Keluar dari ${room.name}?`} action="Keluar dari ruang" destructive
      effect={me.role === 'owner' || me.role === 'admin' ? 'Kamu tetap bisa membuka ruang ini sebagai Administrator.' : 'Kamu tidak lagi melihat ruang ini sampai ditambahkan lagi.'}
      onConfirm={async () => { if (await act(`${roomKey(room.id)}/members/${me.id}`, 'DELETE')) { toast.success(`Kamu keluar dari ${room.name}.`); navigate('/app/ruang') } }} />
  </Card>
}

export default function RoomSettings() {
  return <RoomWorkspace>{(room, me) => {
    const manage = can(room.myRole, 'room.manage')
    return <div className="space-y-4">
      {manage && !room.archived && <General room={room} />}
      {manage && !room.archived && <Features room={room} />}
      {can(room.myRole, 'list.manage') && !room.archived && <RoomLabels room={room} />}
      <Members room={room} me={me} />
      <Danger room={room} me={me} />
    </div>
  }}</RoomWorkspace>
}
