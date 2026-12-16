/** @jsxImportSource react */
// Create or edit an announcement (SPEC "Pengumuman"): room, title, rich body, when it finishes (never, after N days,
// or a date), recipients (everyone in the room by default), and the secret switch. Also "Jadikan pengumuman" from a
// chat message. Loaded lazily with the editor.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import { useCreateRequest } from '../Creates'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import type { Me } from '../../contract'
import { COMM_LIMITS, type PostClose, type PostDetail } from '../../contract-comm'
import { richFromText, type RichDoc } from '../../richtext'
import { Avatars } from '../board/CardTile'
import { fromInputValue, toInputValue } from '../format'
import { PeoplePicker } from '../pickers'
import { roomsFor } from '../QuickCreate'
import { RichEditor } from '../RichText'
import { act, useRoom } from '../tasks'
import { useAppNavigate } from '../nav'
import { DatePicker } from '../DatePicker'

type CloseKind = PostClose['kind']

export default function PostDialog({ me, open, onOpenChange, roomId: preferredRoom, post, source }: {
  me: Me
  open: boolean
  onOpenChange: (open: boolean) => void
  roomId?: number
  /** Editing an announcement. */
  post?: PostDetail
  /** "Jadikan pengumuman": the message it starts from. */
  source?: { messageId: number; text: string; author: string }
}) {
  const navigate = useAppNavigate()
  const rooms = roomsFor(me)
  const initialRoom = post?.roomId ?? (preferredRoom && rooms.some(room => room.id === preferredRoom) ? preferredRoom : rooms[0]?.id ?? 0)
  const [roomId, setRoomId] = useState(initialRoom)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState<RichDoc | null>(null)
  const [closeKind, setCloseKind] = useState<CloseKind>('never')
  const [days, setDays] = useState('7')
  const [date, setDate] = useState('')
  const [everyone, setEveryone] = useState(true)
  const [recipients, setRecipients] = useState<number[]>([])
  const [secret, setSecret] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const submitting = useRef(false)
  const publish = useCreateRequest()
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [editorKey, setEditorKey] = useState(0)
  const { data: room } = useRoom(open ? roomId : 0)
  const people = useMemo(() => room?.members.filter(member => member.id !== (post?.author?.id ?? me.id)).map(member => ({ id: member.id, fullName: member.fullName })) ?? [], [room, post, me.id])

  useEffect(() => {
    if (!open || submitting.current || failed) return
    setRoomId(initialRoom)
    if (post) {
      setTitle(post.title); setBody(post.body); setSecret(post.secret)
      setCloseKind(post.closesAt ? 'date' : 'never'); setDate(post.closesAt ? toInputValue(post.closesAt, me.company.timeZone) : '')
      setEveryone(false); setRecipients(post.recipientIds)
    } else {
      const quote = source ? richFromText(`${source.author}: “${source.text}”`) : null
      setTitle(source ? source.text.split('\n')[0]!.slice(0, COMM_LIMITS.postTitle) : ''); setBody(quote); setSecret(false)
      setCloseKind('never'); setDays('7'); setDate(''); setEveryone(true); setRecipients([])
    }
    setEditorKey(key => key + 1)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  function closeValue(): PostClose | null {
    if (closeKind === 'never') return { kind: 'never' }
    if (closeKind === 'days') {
      const value = Number(days)
      return Number.isInteger(value) && value >= 1 && value <= COMM_LIMITS.closeDays ? { kind: 'days', days: value } : null
    }
    const at = date ? fromInputValue(date, me.company.timeZone) : null
    return at ? { kind: 'date', at } : null
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current || !title.trim() || !roomId) return
    const close = closeValue()
    if (!close) { toast.error('Isi kapan pengumuman selesai.'); return }
    if (!everyone && !recipients.length) { toast.error('Pilih paling sedikit satu penerima.'); return }
    const origin = window.location.href
    submitting.current = true
    setFailed(false)
    setBusy(true)
    if (post) {
      // Sending the same closing time again would reopen a finished announcement.
      const sameClose = post.closesAt ? closeKind === 'date' && date === toInputValue(post.closesAt, me.company.timeZone) : closeKind === 'never'
      const ok = await act(`/api/ruangtim/posts/${post.id}`, 'PATCH', {
        title, body: body ?? { type: 'doc', content: [] }, ...(sameClose ? {} : { close }), recipientIds: everyone ? people.map(person => person.id) : recipients,
      })
      submitting.current = false
      if (!mounted.current) return
      setBusy(false)
      setFailed(!ok)
      if (window.location.href !== origin) return
      if (ok) { toast.success('Pengumuman disimpan.'); onOpenChange(false) }
      return
    }
    const created = await publish('/api/ruangtim/posts', {
      roomId, title, body, close, recipientIds: everyone ? null : recipients, secret, sourceMessageId: source?.messageId ?? null,
    })
    submitting.current = false
    if (!mounted.current) return
    setBusy(false)
    setFailed(!created)
    if (!created || window.location.href !== origin) return
    onOpenChange(false)
    toast.success('Pengumuman dikirim.', { action: { label: 'Buka', onClick: () => navigate(`/app/ruang/${roomId}/pengumuman/${created.id}`) } })
  }

  return <Dialog open={open} onOpenChange={next => { if (!submitting.current) onOpenChange(next) }}>
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{post ? 'Ubah pengumuman' : source ? 'Jadikan pengumuman' : 'Buat pengumuman'}</DialogTitle>
        <DialogDescription>Penerima mendapat notifikasi dan bisa menandai sudah membaca.</DialogDescription>
      </DialogHeader>
      <form id="post-form" onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy} inert={busy} className="space-y-4">
        {!post && <div className="space-y-1.5"><Label htmlFor="post-room">Ruang</Label>
          <Select value={String(roomId)} onValueChange={value => { setRoomId(Number(value)); setRecipients([]) }}>
            <SelectTrigger id="post-room" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{rooms.map(option => <SelectItem key={option.id} value={String(option.id)}>{option.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <div className="space-y-1.5"><Label htmlFor="post-title">Judul</Label>
          <Input id="post-title" value={title} onChange={event => setTitle(event.target.value)} maxLength={COMM_LIMITS.postTitle} required autoFocus placeholder="Libur 25 Desember" />
        </div>
        <div className="space-y-1.5"><Label>Isi</Label>
          <RichEditor key={editorKey} initial={body} people={people} placeholder="Tulis pengumuman… (@ untuk menyebut)" onChange={setBody} className="min-h-32" />
          <p className="text-xs text-muted-foreground">Lampiran bisa ditambahkan setelah pengumuman dibuat.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="post-close">Selesai</Label>
            <Select value={closeKind} onValueChange={value => setCloseKind(value as CloseKind)}>
              <SelectTrigger id="post-close" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="never">Tidak pernah</SelectItem>
                <SelectItem value="days">Otomatis setelah beberapa hari</SelectItem>
                <SelectItem value="date">Pada tanggal tertentu</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {closeKind === 'days' && <div className="space-y-1.5"><Label htmlFor="post-days">Setelah (hari)</Label><Input id="post-days" type="number" min={1} max={COMM_LIMITS.closeDays} value={days} onChange={event => setDays(event.target.value)} /></div>}
          {closeKind === 'date' && <div className="space-y-1.5"><Label>Tanggal selesai</Label><div><DatePicker value={date} onChange={setDate} withTime clearable={false} timeZone={me.company.timeZone} label="Tanggal selesai" /></div></div>}
        </div>
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="post-everyone" className="font-normal">Kirim ke semua anggota ruang{room ? ` (${people.length})` : ''}</Label>
            <Switch id="post-everyone" checked={everyone} onCheckedChange={on => { setEveryone(on); if (!on && !recipients.length) setRecipients(people.map(person => person.id)) }} />
          </div>
          {!everyone && <div className="flex items-center gap-2">
            <Avatars ids={recipients} people={new Map(people.map(person => [person.id, person.fullName]))} max={6} />
            <PeoplePicker people={people} value={recipients} onChange={setRecipients} title="Penerima" trigger={<Button type="button" variant="outline" size="sm">Pilih penerima ({recipients.length})</Button>} />
            <Button type="button" variant="ghost" size="sm" onClick={() => setRecipients(people.map(person => person.id))}>Pilih semua</Button>
          </div>}
        </div>
        {!post && <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
          <div>
            <Label htmlFor="post-secret" className="flex items-center gap-1.5"><Lock className="size-3.5" />Rahasia</Label>
            <p className="text-xs text-muted-foreground">{secret ? 'Hanya penerima, kamu, dan Administrator yang bisa melihat pengumuman ini.' : 'Semua anggota ruang bisa melihat pengumuman ini.'}</p>
          </div>
          <Switch id="post-secret" checked={secret} onCheckedChange={setSecret} />
        </div>}
        </fieldset>
      </form>
      {(busy || failed) && <p role={failed ? 'alert' : 'status'} className="text-sm text-muted-foreground">{busy ? 'Mengirim pengumuman. Tunggu konfirmasi server…' : 'Pengumuman belum terkonfirmasi. Draf tetap tersedia; periksa pengumuman sebelum mengirim lagi.'}</p>}
      <DialogFooter><Button type="submit" form="post-form" disabled={!title.trim() || busy}>{busy ? 'Menyimpan…' : post ? 'Simpan' : 'Kirim pengumuman'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
