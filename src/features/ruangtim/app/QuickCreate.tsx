/** @jsxImportSource react */
// Quick create (SPEC "Quick create"): + Buat, N, or the phone's +. Makes tasks with explicit fields and remembers the
// last room and list; switches to announcements, events, and documents. Parsing of free text ("besok 17.00 @budi")
// comes in phase 4.
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { can } from '../access'
import type { Me } from '../contract'
import { PeoplePicker } from './pickers'
import { Avatars } from './board/CardTile'
import { fromInputValue } from './format'
import { usePrefs } from './me'
import { act, useBoard, useRoom } from './tasks'

/** Rooms where I may add cards: not archived, and mine (Pengelolaan: all). */
export const roomsFor = (me: Me) => me.rooms.filter(room => !room.archived && (room.member || can(me.role, 'room.seeAll')))

type Kind = 'task' | 'post' | 'event' | 'doc'

/** Quick create's kinds: tasks here; announcements, events, and documents open their own dialogs. */
export function KindSwitch({ current, onSwitch }: { current: Kind; onSwitch: (kind: Kind) => void }) {
  return <div role="radiogroup" aria-label="Jenis" className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
    {([['task', 'Tugas'], ['post', 'Pengumuman'], ['event', 'Jadwal'], ['doc', 'Dokumen']] as const).map(([kind, label]) => <button key={kind} type="button" role="radio" aria-checked={current === kind}
      onClick={() => onSwitch(kind)} className="flex-1 rounded-md px-2 py-1 text-muted-foreground aria-checked:bg-background aria-checked:font-medium aria-checked:text-foreground aria-checked:shadow-sm">{label}</button>)}
  </div>
}

export function QuickCreate({ me, open, onOpenChange, roomId: preferredRoom, memberIds, onSwitch }: { me: Me; open: boolean; onOpenChange: (open: boolean) => void; roomId?: number; memberIds?: number[]; onSwitch?: (kind: Kind) => void }) {
  const navigate = useNavigate()
  const save = usePrefs()
  const rooms = roomsFor(me)
  const last = me.prefs.lastCreate
  const initialRoom = preferredRoom ?? (last && rooms.some(room => room.id === last.roomId) ? last.roomId : rooms.find(room => room.kind !== 'hq')?.id ?? rooms[0]?.id ?? 0)
  const [name, setName] = useState('')
  const [roomId, setRoomId] = useState(initialRoom)
  const [listId, setListId] = useState<number | null>(null)
  const [members, setMembers] = useState<number[]>([])
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: board } = useBoard(open ? roomId : 0)
  const { data: room } = useRoom(open ? roomId : 0)

  useEffect(() => { if (open) { setName(''); setRoomId(initialRoom); setMembers(memberIds ?? []); setDue(''); setListId(null) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // The remembered list when it is in this room, otherwise the first list of type "Biasa".
  useEffect(() => {
    if (!board) return
    if (listId && board.lists.some(list => list.id === listId)) return
    const remembered = last && last.roomId === roomId ? board.lists.find(list => list.id === last.listId) : undefined
    setListId((remembered ?? board.lists.find(list => list.completeType === 'todo') ?? board.lists[0])?.id ?? null)
  }, [board, roomId, open, listId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!listId || !name.trim()) return
    setBusy(true)
    const dueAt = due ? fromInputValue(due, me.company.timeZone) : null
    const created = await act<{ id: number }>('/api/ruangtim/cards', 'POST', { listId, name, memberIds: members, dueAt })
    setBusy(false)
    if (!created) return
    void save({ lastCreate: { roomId, listId } }).catch(() => {})
    onOpenChange(false)
    toast.success('Tugas dibuat.', { action: { label: 'Buka', onClick: () => navigate(`/app/ruang/${roomId}/tugas?kartu=${created.id}`) } })
  }

  const people = room?.members.map(member => ({ id: member.id, fullName: member.fullName })) ?? []
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>Buat tugas</DialogTitle><DialogDescription>Enter untuk menyimpan. Ruang dan list terakhir diingat.</DialogDescription></DialogHeader>
      {onSwitch && <KindSwitch current="task" onSwitch={kind => { if (kind !== 'task') onSwitch(kind) }} />}
      {rooms.length === 0
        ? <p className="text-sm text-muted-foreground">Kamu belum ada di ruang mana pun.</p>
        : <form id="quick-create" onSubmit={submit} className="space-y-4">
          <Input value={name} onChange={event => setName(event.target.value)} maxLength={200} autoFocus placeholder="Kirim RAB ke Bu Sari" aria-label="Nama tugas" className="h-11 text-base" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="qc-room">Ruang</Label>
              <Select value={String(roomId)} onValueChange={value => { setRoomId(Number(value)); setListId(null); setMembers([]) }}>
                <SelectTrigger id="qc-room" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{rooms.map(option => <SelectItem key={option.id} value={String(option.id)}>{option.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="qc-list">List</Label>
              <Select value={listId ? String(listId) : ''} onValueChange={value => setListId(Number(value))} disabled={!board?.lists.length}>
                <SelectTrigger id="qc-list" className="w-full"><SelectValue placeholder={board && !board.lists.length ? 'Belum ada list' : 'Pilih list'} /></SelectTrigger>
                <SelectContent>{board?.lists.map(list => <SelectItem key={list.id} value={String(list.id)}>{list.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="qc-due">Tenggat <span className="font-normal text-muted-foreground">(boleh kosong)</span></Label>
              <Input id="qc-due" type="datetime-local" value={due} onChange={event => setDue(event.target.value)} />
            </div>
            <div className="space-y-1.5"><Label>Anggota</Label>
              <div className="flex h-9 items-center gap-2">
                <Avatars ids={members} people={new Map(people.map(person => [person.id, person.fullName]))} max={4} />
                <PeoplePicker people={people} value={members} onChange={setMembers} trigger={<Button type="button" variant="outline" size="sm">{members.length ? 'Ubah' : 'Pilih'}</Button>} />
              </div>
            </div>
          </div>
        </form>}
      <DialogFooter><Button type="submit" form="quick-create" disabled={!name.trim() || !listId || busy}>{busy ? 'Membuat…' : 'Buat tugas'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
