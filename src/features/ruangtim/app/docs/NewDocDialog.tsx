/** @jsxImportSource react */
// "Buat dokumen": a title in a room (and folder); the document opens in edit mode. Used by Dokumen & File and by
// Quick create.
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import type { Me } from '../../contract'
import { COMM_LIMITS } from '../../contract-comm'
import { roomsFor } from '../QuickCreate'
import { act } from '../tasks'

export function NewDocDialog({ me, open, onOpenChange, roomId: preferredRoom, folderId = null }: { me: Me; open: boolean; onOpenChange: (open: boolean) => void; roomId?: number; folderId?: number | null }) {
  const navigate = useNavigate()
  const rooms = roomsFor(me)
  const initialRoom = preferredRoom ?? me.prefs.lastCreate?.roomId ?? rooms[0]?.id ?? 0
  const [roomId, setRoomId] = useState(initialRoom)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setTitle(''); setRoomId(initialRoom) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const created = await act<{ id: number }>('/api/ruangtim/docs', 'POST', { roomId, folderId: roomId === preferredRoom ? folderId : null, title })
    setBusy(false)
    if (!created) return
    onOpenChange(false)
    navigate(`/app/ruang/${roomId}/dokumen/d/${created.id}?ubah=1`)
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Buat dokumen</DialogTitle><DialogDescription>Ditulis langsung di aplikasi; setiap simpan menyimpan versi sebelumnya.</DialogDescription></DialogHeader>
      <form id="new-doc" onSubmit={submit} className="space-y-4">
        {!preferredRoom && <div className="space-y-1.5"><Label htmlFor="doc-room">Ruang</Label>
          <Select value={String(roomId)} onValueChange={value => setRoomId(Number(value))}>
            <SelectTrigger id="doc-room" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{rooms.map(room => <SelectItem key={room.id} value={String(room.id)}>{room.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <div className="space-y-1.5"><Label htmlFor="doc-title">Judul</Label>
          <Input id="doc-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={COMM_LIMITS.docTitle} autoFocus required placeholder="SOP gudang" />
        </div>
      </form>
      <DialogFooter><Button type="submit" form="new-doc" disabled={!title.trim() || busy || !roomId}>{busy ? 'Membuat…' : 'Buat dan tulis'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
