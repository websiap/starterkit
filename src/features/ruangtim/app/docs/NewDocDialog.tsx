/** @jsxImportSource react */
// "Buat dokumen": a title in a room (and folder); the document opens in edit mode. Used by Dokumen & File and by
// Quick create.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import type { Me } from '../../contract'
import { COMM_LIMITS } from '../../contract-comm'
import { roomsFor } from '../QuickCreate'
import { useCreateRequest } from '../Creates'
import { useAppNavigate } from '../nav'

export function NewDocDialog({ me, open, onOpenChange, roomId: preferredRoom, folderId = null }: { me: Me; open: boolean; onOpenChange: (open: boolean) => void; roomId?: number; folderId?: number | null }) {
  const navigate = useAppNavigate()
  const rooms = roomsFor(me)
  const initialRoom = preferredRoom ?? me.prefs.lastCreate?.roomId ?? rooms[0]?.id ?? 0
  const [roomId, setRoomId] = useState(initialRoom)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const submitting = useRef(false)
  const createDoc = useCreateRequest()
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { if (open && !submitting.current && !failed) { setTitle(''); setRoomId(initialRoom) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current || !title.trim() || !roomId) return
    const origin = window.location.href
    submitting.current = true
    setFailed(false)
    setBusy(true)
    const created = await createDoc('/api/ruangtim/docs', { roomId, folderId: roomId === preferredRoom ? folderId : null, title })
    submitting.current = false
    if (!mounted.current) return
    setBusy(false)
    setFailed(!created)
    if (!created || window.location.href !== origin) return
    onOpenChange(false)
    navigate(`/app/ruang/${roomId}/dokumen/d/${created.id}?ubah=1`)
  }
  return <Dialog open={open} onOpenChange={next => { if (!submitting.current) onOpenChange(next) }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Buat dokumen</DialogTitle><DialogDescription>Ditulis langsung di aplikasi; setiap simpan menyimpan versi sebelumnya.</DialogDescription></DialogHeader>
      <form id="new-doc" onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy} inert={busy} className="space-y-4">
        {!preferredRoom && <div className="space-y-1.5"><Label htmlFor="doc-room">Ruang</Label>
          <Select value={String(roomId)} onValueChange={value => setRoomId(Number(value))}>
            <SelectTrigger id="doc-room" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{rooms.map(room => <SelectItem key={room.id} value={String(room.id)}>{room.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <div className="space-y-1.5"><Label htmlFor="doc-title">Judul</Label>
          <Input id="doc-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={COMM_LIMITS.docTitle} autoFocus required placeholder="SOP gudang" />
        </div>
        </fieldset>
      </form>
      {(busy || failed) && <p role={failed ? 'alert' : 'status'} className="text-sm text-muted-foreground">{busy ? 'Membuat dokumen. Tunggu konfirmasi server…' : 'Dokumen belum terkonfirmasi. Judul tetap tersedia; periksa daftar sebelum membuat lagi.'}</p>}
      <DialogFooter><Button type="submit" form="new-doc" disabled={!title.trim() || busy || !roomId}>{busy ? 'Membuat…' : 'Buat dan tulis'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
