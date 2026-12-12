/** @jsxImportSource react */
// "Jadikan tugas" (SPEC "Chat → task"): name from the message, room (this one by default), list (its first "Biasa"
// list), members (the sender), optional due date. The chat gets a system line pointing at the card.
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import type { Me } from '../../contract'
import type { Message } from '../../contract-comm'
import { Avatars } from '../board/CardTile'
import { fromInputValue } from '../format'
import { PeoplePicker } from '../pickers'
import { roomsFor } from '../QuickCreate'
import { act, useBoard, useRoom } from '../tasks'
import { DatePicker } from '../DatePicker'

export function MakeTaskDialog({ message, me, defaultRoomId, onClose }: { message: Message | null; me: Me; defaultRoomId: number | null; onClose: () => void }) {
  const navigate = useNavigate()
  const rooms = roomsFor(me)
  const open = !!message
  const fallback = defaultRoomId && rooms.some(room => room.id === defaultRoomId) ? defaultRoomId : me.prefs.lastCreate?.roomId ?? rooms.find(room => room.kind !== 'hq')?.id ?? rooms[0]?.id ?? 0
  const [roomId, setRoomId] = useState(fallback)
  const [name, setName] = useState('')
  const [listId, setListId] = useState<number | null>(null)
  const [members, setMembers] = useState<number[]>([])
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: board } = useBoard(open ? roomId : 0)
  const { data: room } = useRoom(open ? roomId : 0)

  useEffect(() => {
    if (!message) return
    setRoomId(fallback)
    setName((message.text || message.file?.name || 'Tugas dari chat').split('\n')[0]!.slice(0, 200))
    setDue('')
    setListId(null)
    setMembers(message.author ? [message.author.id] : [])
  }, [message]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (board && !board.lists.some(list => list.id === listId)) setListId((board.lists.find(list => list.completeType === 'todo') ?? board.lists[0])?.id ?? null)
  }, [board, listId])
  // Members must belong to the chosen room.
  const people = room?.members.map(member => ({ id: member.id, fullName: member.fullName })) ?? []
  useEffect(() => { if (room) setMembers(list => list.filter(id => room.members.some(member => member.id === id))) }, [room])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!message || !listId || !name.trim()) return
    setBusy(true)
    const made = await act<{ id: number; roomId: number }>(`/api/ruangtim/messages/${message.id}/task`, 'POST', {
      listId, name, memberIds: members, dueAt: due ? fromInputValue(due, me.company.timeZone) : null,
    })
    setBusy(false)
    if (!made) return
    onClose()
    toast.success('Tugas dibuat dari pesan.', { action: { label: 'Buka', onClick: () => navigate(`/app/ruang/${made.roomId}/tugas?kartu=${made.id}`) } })
  }
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose() }}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>Jadikan tugas</DialogTitle><DialogDescription>Deskripsi tugas mengutip pesannya; chat mendapat tautan ke tugas.</DialogDescription></DialogHeader>
      {message && <blockquote className="line-clamp-3 border-l-2 pl-3 text-sm text-muted-foreground">{message.author?.fullName ?? 'Mantan anggota'}: {message.text || message.file?.name}</blockquote>}
      <form id="make-task" onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="mt-name">Nama tugas</Label><Input id="mt-name" value={name} onChange={event => setName(event.target.value)} maxLength={200} autoFocus /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="mt-room">Ruang</Label>
            <Select value={String(roomId)} onValueChange={value => { setRoomId(Number(value)); setListId(null) }}>
              <SelectTrigger id="mt-room" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{rooms.map(option => <SelectItem key={option.id} value={String(option.id)}>{option.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="mt-list">List</Label>
            <Select value={listId ? String(listId) : ''} onValueChange={value => setListId(Number(value))} disabled={!board?.lists.length}>
              <SelectTrigger id="mt-list" className="w-full"><SelectValue placeholder={board && !board.lists.length ? 'Belum ada list' : 'Pilih list'} /></SelectTrigger>
              <SelectContent>{board?.lists.map(list => <SelectItem key={list.id} value={String(list.id)}>{list.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="mt-due">Tenggat <span className="font-normal text-muted-foreground">(boleh kosong)</span></Label>
            <div><DatePicker value={due} onChange={setDue} withTime timeZone={me.company.timeZone} label="Tenggat" placeholder="Tanpa tenggat" /></div>
          </div>
          <div className="space-y-1.5"><Label>Anggota</Label>
            <div className="flex h-9 items-center gap-2">
              <Avatars ids={members} people={new Map(people.map(person => [person.id, person.fullName]))} max={4} />
              <PeoplePicker people={people} value={members} onChange={setMembers} trigger={<Button type="button" variant="outline" size="sm">{members.length ? 'Ubah' : 'Pilih'}</Button>} />
            </div>
          </div>
        </div>
      </form>
      <DialogFooter><Button type="submit" form="make-task" disabled={!name.trim() || !listId || busy}>{busy ? 'Membuat…' : 'Buat tugas'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
