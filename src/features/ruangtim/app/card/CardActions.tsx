/** @jsxImportSource react */
// "Pindahkan" and "Salin" from the card sheet: to any list of a room I may add cards to. A move to another room says
// what it drops and asks first (it changes who sees the card); a move within the room offers "Urungkan" instead.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import type { Me } from '../../contract'
import { COPY_LABELS, COPY_PARTS, type CardDetail, type CopyPart, type MovePreview } from '../../contract-tasks'
import { act, moveCard, useBoard } from '../tasks'
import { useCreateRequest } from '../Creates'

/** Room and list pickers. When the list is not in the chosen room, it becomes the room's first list of type "Biasa". */
function Destination({ me, roomId, listId, onRoom, onList }: { me: Me; roomId: number; listId: number | null; onRoom: (id: number) => void; onList: (id: number) => void }) {
  const { data: board } = useBoard(roomId)
  const rooms = me.rooms.filter(room => !room.archived)
  useEffect(() => {
    if (!board || board.lists.some(list => list.id === listId)) return
    const next = board.lists.find(list => list.completeType === 'todo') ?? board.lists[0]
    if (next) onList(next.id)
  }, [board, roomId]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="grid gap-3 sm:grid-cols-2">
    <div className="space-y-1.5"><Label>Ruang</Label>
      <Select value={String(roomId)} onValueChange={value => onRoom(Number(value))}>
        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{rooms.map(room => <SelectItem key={room.id} value={String(room.id)}>{room.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <div className="space-y-1.5"><Label>List</Label>
      <Select value={listId ? String(listId) : ''} onValueChange={value => onList(Number(value))} disabled={!board?.lists.length}>
        <SelectTrigger className="w-full"><SelectValue placeholder={board && !board.lists.length ? 'Ruang ini belum punya list' : 'Pilih list'} /></SelectTrigger>
        <SelectContent>{board?.lists.map(list => <SelectItem key={list.id} value={String(list.id)}>{list.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  </div>
}

export function MoveDialog({ card, me, open, onOpenChange }: { card: CardDetail; me: Me; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [roomId, setRoomId] = useState(card.roomId)
  const [listId, setListId] = useState<number | null>(card.listId)
  const [position, setPosition] = useState<'top' | 'bottom'>('bottom')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  useEffect(() => { if (open) { setRoomId(card.roomId); setListId(card.listId); setPosition('bottom') } }, [open, card.roomId, card.listId])
  const crossRoom = roomId !== card.roomId
  const { data: board } = useBoard(open && !crossRoom ? roomId : 0)
  const { data: preview } = useQuery<MovePreview>({ queryKey: [`/api/ruangtim/cards/${card.id}/move?listId=${listId}`], enabled: open && crossRoom && !!listId })
  const target = me.rooms.find(room => room.id === roomId)

  async function move() {
    if (!listId) return
    if (!crossRoom) {
      if (!board) return
      moveCard(board, card.id, listId, position === 'top' ? 0 : null)
      onOpenChange(false)
      return
    }
    setBusy(true)
    const result = await act(`/api/ruangtim/cards/${card.id}/move`, 'POST', { listId, index: position })
    setBusy(false)
    if (!result) return
    onOpenChange(false)
    toast.success(`Tugas dipindahkan ke ${target?.name}.`)
    navigate(`/app/ruang/${roomId}/tugas?kartu=${card.id}`)
  }

  const dropped = preview && (preview.droppedLabels.length > 0 || preview.droppedMembers.length > 0)
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Pindahkan tugas</DialogTitle><DialogDescription>Ke list lain di ruang ini, atau ke ruang lain.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        <Destination me={me} roomId={roomId} listId={listId} onRoom={setRoomId} onList={setListId} />
        <Tabs value={position} onValueChange={value => setPosition(value as 'top' | 'bottom')}><TabsList><TabsTrigger value="top">Paling atas</TabsTrigger><TabsTrigger value="bottom">Paling bawah</TabsTrigger></TabsList></Tabs>
        {crossRoom && <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
          <p>Tugas ini akan terlihat oleh anggota <b>{target?.name}</b>, bukan lagi oleh anggota {card.roomName}. Komentar, lampiran, dan ceklis ikut pindah.</p>
          {dropped && <p className="text-muted-foreground">Yang tidak ikut: {[...preview.droppedLabels.map(name => `label "${name}"`), ...preview.droppedMembers.map(name => `${name} (bukan anggota ruang tujuan)`)].join(', ')}.</p>}
        </div>}
      </div>
      <DialogFooter>
        <Button onClick={() => void move()} disabled={!listId || busy || (crossRoom ? !preview : !board)}>
          {busy ? 'Memindahkan…' : crossRoom ? `Pindahkan ke ${target?.name ?? 'ruang lain'}` : 'Pindahkan'}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

export function CopyDialog({ card, me, open, onOpenChange, onCopied }: { card: CardDetail; me: Me; open: boolean; onOpenChange: (open: boolean) => void; onCopied: (id: number, roomId: number) => void }) {
  const [name, setName] = useState('')
  const [roomId, setRoomId] = useState(card.roomId)
  const [listId, setListId] = useState<number | null>(card.listId)
  const [keep, setKeep] = useState<CopyPart[]>([...COPY_PARTS])
  const [position, setPosition] = useState<'top' | 'bottom'>('bottom')
  const [busy, setBusy] = useState(false)
  const { data: sourceBoard } = useBoard(card.roomId)
  const copyCard = useCreateRequest()
  // A copy of a finished or cancelled card starts in the first "Biasa" list: it is new work.
  useEffect(() => {
    if (!open) return
    setName(`${card.name} (salinan)`.slice(0, 200)); setRoomId(card.roomId); setKeep([...COPY_PARTS])
    setListId(card.completeType === 'todo' ? card.listId : sourceBoard?.lists.find(list => list.completeType === 'todo')?.id ?? card.listId)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  async function copy() {
    if (!listId || !name.trim() || busy) return
    setBusy(true)
    const result = await copyCard(`/api/ruangtim/cards/${card.id}/copy`, { listId, name, keep, position })
    setBusy(false)
    if (result) { toast.success('Tugas disalin.'); onOpenChange(false); onCopied(result.id, roomId) }
  }
  return <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next) }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle>Salin tugas</DialogTitle><DialogDescription>Catatan dan tanggal selalu ikut. Pilih yang lain.</DialogDescription></DialogHeader>
      <fieldset disabled={busy} inert={busy} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="copy-name">Nama</Label><Input id="copy-name" value={name} onChange={event => setName(event.target.value)} maxLength={200} /></div>
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="mb-1.5 text-sm font-medium">Ikut disalin</legend>
          {COPY_PARTS.map(part => <label key={part} className="flex items-center gap-2 text-sm">
            <Checkbox checked={keep.includes(part)} onCheckedChange={on => setKeep(current => on ? [...current, part] : current.filter(p => p !== part))} />{COPY_LABELS[part]}
          </label>)}
        </fieldset>
        <Destination me={me} roomId={roomId} listId={listId} onRoom={setRoomId} onList={setListId} />
        <Tabs value={position} onValueChange={value => setPosition(value as 'top' | 'bottom')}><TabsList><TabsTrigger value="top">Paling atas</TabsTrigger><TabsTrigger value="bottom">Paling bawah</TabsTrigger></TabsList></Tabs>
      </fieldset>
      <DialogFooter><Button onClick={() => void copy()} disabled={!listId || !name.trim() || busy}>{busy ? 'Menyalin…' : 'Salin tugas'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
