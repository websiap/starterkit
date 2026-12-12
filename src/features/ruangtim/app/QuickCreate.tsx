/** @jsxImportSource react */
// Quick create (SPEC "Quick create"): + Buat, N, or the phone's +. Makes tasks and remembers the last room and list;
// switches to announcements, events, and documents. The name is read as free text ("besok 17.00 @budi #RAB",
// quickparse.ts): what it finds shows as chips that can be dismissed, and explicit fields win over it.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AtSign, CalendarDays, Clock, Hash, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { can } from '../access'
import { quickParse, type QuickToken } from '../quickparse'
import { cn } from '@/ui/utils'
import type { Me } from '../contract'
import { PeoplePicker } from './pickers'
import { Avatars } from './board/CardTile'
import { dayKey, fromInputValue, toInputValue } from './format'
import { usePrefs } from './me'
import { act, useBoard, useRoom } from './tasks'
import { useAppNavigate } from './nav'
import { DatePicker } from './DatePicker'

/** Rooms where I may add cards: not archived, and mine (Pengelolaan: all). */
export const roomsFor = (me: Me) => me.rooms.filter(room => !room.archived && (room.member || can(me.role, 'room.seeAll')))

type Kind = 'task' | 'post' | 'event' | 'doc'

const CHIP_DAY = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** One part of the free text: what it sets, and a button to dismiss (or bring back) it. */
function Chip({ token, dismissed, onToggle }: { token: QuickToken; dismissed: boolean; onToggle: () => void }) {
  const unclear = token.kind === 'member' && token.person === null
  const [Icon, text] = token.kind === 'date' ? [CalendarDays, CHIP_DAY.format(Date.parse(`${token.day}T00:00:00Z`))]
    : token.kind === 'time' ? [Clock, token.time.replace(':', '.')]
    : token.kind === 'member' ? [AtSign, token.person?.fullName ?? (token.matches ? `${token.text}: ${token.matches} orang cocok, pilih di Anggota` : `${token.text} tidak ada di ruang ini`)]
    : [Hash, token.id === null ? `${token.name} (label baru)` : token.name]
  return <span className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs', unclear ? 'border-dashed text-muted-foreground'
    : dismissed ? 'text-muted-foreground line-through' : 'border-primary/40 bg-primary/10')}>
    <Icon className="size-3.5" />{text}
    {!unclear && <button type="button" className="rounded-sm opacity-70 hover:opacity-100" aria-label={dismissed ? `Pakai lagi ${token.text}` : `Abaikan ${token.text}`} onClick={onToggle}>
      {dismissed ? <span className="px-0.5 no-underline">↺</span> : <X className="size-3" />}
    </button>}
  </span>
}

/** Quick create's kinds: tasks here; announcements, events, and documents open their own dialogs. */
export function KindSwitch({ current, onSwitch }: { current: Kind; onSwitch: (kind: Kind) => void }) {
  return <div role="radiogroup" aria-label="Jenis" className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
    {([['task', 'Tugas'], ['post', 'Pengumuman'], ['event', 'Jadwal'], ['doc', 'Dokumen']] as const).map(([kind, label]) => <button key={kind} type="button" role="radio" aria-checked={current === kind}
      onClick={() => onSwitch(kind)} className="flex-1 rounded-md px-2 py-1 text-muted-foreground aria-checked:bg-background aria-checked:font-medium aria-checked:text-foreground aria-checked:shadow-sm">{label}</button>)}
  </div>
}

export function QuickCreate({ me, open, onOpenChange, roomId: preferredRoom, memberIds, onSwitch }: { me: Me; open: boolean; onOpenChange: (open: boolean) => void; roomId?: number; memberIds?: number[]; onSwitch?: (kind: Kind) => void }) {
  const navigate = useAppNavigate()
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
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  const nameInput = useRef<HTMLInputElement>(null)
  const { data: board } = useBoard(open ? roomId : 0)
  const { data: room } = useRoom(open ? roomId : 0)
  const timeZone = me.company.timeZone
  const people = room?.members.map(member => ({ id: member.id, fullName: member.fullName })) ?? []
  const parsed = useMemo(() => {
    const now = Date.now()
    return quickParse(name, { today: dayKey(now, timeZone), now: toInputValue(now, timeZone).slice(11), people, labels: board?.labels ?? [] }, dismissed)
  }, [name, timeZone, room, board, dismissed]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (key: string) => setDismissed(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })

  useEffect(() => { if (open) { setName(''); setRoomId(initialRoom); setMembers(memberIds ?? []); setDue(''); setListId(null); setDismissed(new Set()) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // The remembered list when it is in this room, otherwise the first list of type "Biasa".
  useEffect(() => {
    if (!board) return
    if (listId && board.lists.some(list => list.id === listId)) return
    const remembered = last && last.roomId === roomId ? board.lists.find(list => list.id === last.listId) : undefined
    setListId((remembered ?? board.lists.find(list => list.completeType === 'todo') ?? board.lists[0])?.id ?? null)
  }, [board, roomId, open, listId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(event: FormEvent) {
    event.preventDefault()
    const cardName = parsed.name || name.trim()
    if (!listId || !cardName) return
    setBusy(true)
    // The explicit field wins over a date in the text; a day without a time is due at 17.00.
    const dueAt = due ? fromInputValue(due, timeZone) : parsed.due ? fromInputValue(`${parsed.due.day}T${parsed.due.time ?? '17:00'}`, timeZone) : null
    const labelIds: number[] = []
    for (const label of parsed.labels) {
      const id = label.id ?? (await act<{ id: number }>(`/api/ruangtim/rooms/${roomId}/labels`, 'POST', { name: label.name, color: 'gray' }))?.id
      if (id) labelIds.push(id)
    }
    const created = await act<{ id: number }>('/api/ruangtim/cards', 'POST', { listId, name: cardName, memberIds: [...new Set([...members, ...parsed.memberIds])], dueAt, labelIds })
    setBusy(false)
    if (!created) return
    void save({ lastCreate: { roomId, listId } }).catch(() => {})
    onOpenChange(false)
    toast.success('Tugas dibuat.', { action: { label: 'Buka', onClick: () => navigate(`/app/ruang/${roomId}/tugas?kartu=${created.id}`) } })
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    {/* The name box gets the focus, whatever opened the dialog (the + menu would hand it to the kind switch). */}
    <DialogContent className="sm:max-w-lg" onOpenAutoFocus={event => { event.preventDefault(); nameInput.current?.focus() }}>
      <DialogHeader><DialogTitle>Buat tugas</DialogTitle><DialogDescription>Tulis bebas, misalnya “besok 17.00 @budi #RAB”. Enter untuk menyimpan.</DialogDescription></DialogHeader>
      {onSwitch && <KindSwitch current="task" onSwitch={kind => { if (kind !== 'task') onSwitch(kind) }} />}
      {rooms.length === 0
        ? <p className="text-sm text-muted-foreground">Kamu belum ada di ruang mana pun.</p>
        : <form id="quick-create" onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Input ref={nameInput} value={name} onChange={event => setName(event.target.value)} maxLength={200} autoFocus placeholder="Kirim RAB ke Bu Sari besok 17.00 @budi" aria-label="Nama tugas" className="h-11 text-base" />
            {parsed.tokens.length > 0 && <div className="flex flex-wrap items-center gap-1.5" aria-label="Dibaca dari teks">
              {parsed.tokens.map(token => <Chip key={token.key} token={token} dismissed={dismissed.has(token.key)} onToggle={() => toggle(token.key)} />)}
              {parsed.name !== name.trim() && <span className="text-xs text-muted-foreground">Nama: “{parsed.name}”</span>}
              {due && parsed.due && <span className="text-xs text-muted-foreground">Tenggat memakai kolom Tenggat di bawah.</span>}
            </div>}
          </div>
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
              <div><DatePicker value={due} onChange={setDue} withTime timeZone={timeZone} label="Tenggat" placeholder="Tanpa tenggat" /></div>
            </div>
            <div className="space-y-1.5"><Label>Anggota</Label>
              <div className="flex h-9 items-center gap-2">
                <Avatars ids={members} people={new Map(people.map(person => [person.id, person.fullName]))} max={4} />
                <PeoplePicker people={people} value={members} onChange={setMembers} trigger={<Button type="button" variant="outline" size="sm">{members.length ? 'Ubah' : 'Pilih'}</Button>} />
              </div>
            </div>
          </div>
        </form>}
      <DialogFooter><Button type="submit" form="quick-create" disabled={!(parsed.name || name.trim()) || !listId || busy}>{busy ? 'Membuat…' : 'Buat tugas'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
