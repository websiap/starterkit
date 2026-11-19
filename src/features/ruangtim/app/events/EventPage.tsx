/** @jsxImportSource react */
// One event at one occurrence (`?at=`): when, where (a meeting link opens in a new tab), repeat and reminder,
// participants, notes, attachments, then the comments of that occurrence ("rekap hasil meeting"). Its author and room
// leaders edit it, cancel or bring back an occurrence, make it secret or public (with confirmation), and archive it.
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, Bell, CalendarX2, ChevronLeft, Clock, Lock, LockOpen, MapPin, MoreHorizontal, Pencil, Repeat, RotateCcw, Users, ShieldCheck } from 'lucide-react'
import { ItemAccessDialog } from '../ItemAccess'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import { REMINDER_LABELS, type EventDetail } from '../../contract-schedule'
import { describeDays, type EventRepeat } from '../../recurrence'
import { Avatars } from '../board/CardTile'
import { Attachments, Comments, Section } from '../card/CardParts'
import { quietPost, useCommentsOf } from '../comm'
import { SensitiveDialog } from '../feedback'
import { dayKey } from '../format'
import { RichView } from '../RichText'
import { RoomWorkspace } from '../RoomWorkspace'
import { act } from '../tasks'
import { eventPath, longDay, timeRange, useEvent } from '../schedule'

const EventDialog = lazy(() => import('./EventDialog'))

/** "Setiap minggu: Senin, Kamis · sampai 31 Des 2026". */
export function describeRepeat(repeat: EventRepeat, startsAt: number, timeZone: string): string | null {
  if (repeat.freq === 'none') return null
  const what = repeat.freq === 'daily' ? 'Setiap hari'
    : repeat.freq === 'weekly' ? `Setiap ${repeat.days?.length ? describeDays(repeat.days) : longDay(dayKey(startsAt, timeZone), timeZone).split(',')[0]}`
    : `Setiap bulan, tanggal ${Number(dayKey(startsAt, timeZone).slice(8, 10))}`
  const until = repeat.until ? ` · sampai ${new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${repeat.until}T00:00:00Z`))}`
    : repeat.count ? ` · ${repeat.count} kali` : ''
  return what + until
}

const isUrl = (value: string) => /^https?:\/\/\S+$/i.test(value)

function Event({ eventId, at, room, me }: { eventId: number; at: number | null; room: Room; me: Me }) {
  const timeZone = me.company.timeZone
  const [, setParams] = useSearchParams()
  const { data: event, error } = useEvent(eventId, at)
  const [editing, setEditing] = useState(false)
  const [secretChange, setSecretChange] = useState(false)
  const [access, setAccess] = useState(false)
  useEffect(() => { quietPost(`${eventPath(eventId)}/read`) }, [eventId])
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!event) return <div className="h-40" role="status" aria-label="Memuat" />
  const occurrence = event.occurrence
  const repeating = event.repeat.freq !== 'none'
  const change = (body: Record<string, unknown>, message: string) => void act(eventPath(event.id), 'PATCH', body, message)
  const people = room.members.map(member => ({ id: member.id, fullName: member.fullName }))
  const choices = occurrence && !event.upcoming.some(item => item.start === occurrence.start) ? [occurrence, ...event.upcoming] : event.upcoming
  return <article className="mx-auto max-w-3xl space-y-6">
    <div className="space-y-3">
      <Link to={`/app/ruang/${room.id}/jadwal`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Jadwal ruang</Link>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">{event.secret && <Lock className="size-4 text-muted-foreground" aria-label="Rahasia" />}{event.title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {event.archived && <Badge variant="outline">Diarsipkan</Badge>}
            {occurrence?.cancelled && <Badge variant="destructive">Dibatalkan</Badge>}
          </div>
        </div>
        {event.allowed.edit && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Aksi jadwal"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil />Ubah</DropdownMenuItem>
            {occurrence && (occurrence.cancelled
              ? <DropdownMenuItem onSelect={() => change({ cancel: { at: occurrence.start, cancelled: false } }, 'Jadwal ini berlaku lagi.')}><RotateCcw />Batalkan pembatalan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => change({ cancel: { at: occurrence.start, cancelled: true } }, repeating ? 'Kejadian ini dibatalkan. Jadwal lain tetap.' : 'Jadwal dibatalkan.')}><CalendarX2 />{repeating ? 'Batalkan kejadian ini' : 'Batalkan'}</DropdownMenuItem>)}
            <DropdownMenuItem onSelect={() => setAccess(true)}><ShieldCheck />Peran khusus</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSecretChange(true)}>{event.secret ? <><LockOpen />Jadikan publik</> : <><Lock />Rahasiakan</>}</DropdownMenuItem>
            <DropdownMenuSeparator />
            {event.archived
              ? <DropdownMenuItem onSelect={() => change({ archived: false }, 'Jadwal dipulihkan.')}><ArchiveRestore />Pulihkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => change({ archived: true }, 'Jadwal diarsipkan.')}><Archive />Arsipkan</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
    </div>

    <dl className="grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-[auto_1fr]">
      {occurrence && <><dt className="flex items-center gap-2 text-muted-foreground"><Clock className="size-4" />Waktu</dt>
        <dd className="space-y-2">
          <p className={occurrence.cancelled ? 'line-through' : ''}><span className="capitalize">{longDay(dayKey(occurrence.start, timeZone), timeZone)}</span> · {timeRange({ ...occurrence, allDay: event.allDay }, timeZone)}</p>
          {repeating && choices.length > 1 && <Select value={String(occurrence.start)} onValueChange={value => setParams({ at: value }, { replace: true })}>
            <SelectTrigger className="h-8 w-full sm:w-72" aria-label="Pilih kejadian"><SelectValue /></SelectTrigger>
            <SelectContent>{choices.map(item => <SelectItem key={item.start} value={String(item.start)}>
              {new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', ...(event.allDay ? {} : { hour: '2-digit', minute: '2-digit' }), timeZone }).format(item.start)}
              {event.cancelled.includes(item.start) ? ' (dibatalkan)' : ''}
            </SelectItem>)}</SelectContent>
          </Select>}
        </dd></>}
      {repeating && <><dt className="flex items-center gap-2 text-muted-foreground"><Repeat className="size-4" />Ulangi</dt><dd>{describeRepeat(event.repeat, event.startsAt, timeZone)}</dd></>}
      {event.location && <><dt className="flex items-center gap-2 text-muted-foreground"><MapPin className="size-4" />Tempat</dt>
        <dd className="min-w-0 break-words">{isUrl(event.location) ? <a href={event.location} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">{event.location}</a> : event.location}</dd></>}
      <dt className="flex items-center gap-2 text-muted-foreground"><Bell className="size-4" />Pengingat</dt>
      <dd>{event.reminderMinutes ? `${REMINDER_LABELS[event.reminderMinutes]} dan saat mulai` : 'Saat mulai'}</dd>
      <dt className="flex items-center gap-2 text-muted-foreground"><Users className="size-4" />Peserta</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <Avatars ids={event.participants.map(person => person.id)} people={new Map(event.participants.map(person => [person.id, person.fullName]))} max={8} />
        <span className="text-muted-foreground">{event.participants.length} orang{event.author ? ` · dibuat ${event.author.fullName}` : ''}</span>
      </dd>
    </dl>

    {event.notes && <Section title="Catatan"><RichView doc={event.notes} className="text-[15px]" /></Section>}
    {(event.files.length > 0 || event.allowed.edit) && <Section title="Lampiran">
      <Attachments files={event.files} archived={room.archived} canEdit={event.allowed.edit} meId={me.id} leader={can(room.myRole, 'item.edit')} targetType="event" targetId={event.id} where="jadwal ini" />
    </Section>}
    {occurrence && <EventComments event={event} at={repeating ? occurrence.start : null} people={people} />}
    {editing && <Suspense fallback={null}><EventDialog me={me} open onOpenChange={setEditing} event={event} /></Suspense>}
    <ItemAccessDialog type="event" id={event.id} open={access} onOpenChange={setAccess} />
    <SensitiveDialog open={secretChange} onOpenChange={setSecretChange} title={event.secret ? 'Jadikan jadwal publik?' : 'Rahasiakan jadwal?'}
      effect={event.secret ? `Semua anggota ${room.name} akan bisa melihat jadwal ini.` : `Jadwal ini hanya akan terlihat oleh ${event.participants.length} pesertanya, pembuatnya, dan Administrator.`}
      action={event.secret ? 'Jadikan publik' : 'Rahasiakan jadwal'}
      onConfirm={async () => { if (await act(eventPath(event.id), 'PATCH', { secret: !event.secret })) toast.success(event.secret ? 'Jadwal kini publik.' : 'Jadwal dirahasiakan.'); setSecretChange(false) }} />
  </article>
}

function EventComments({ event, at, people }: { event: EventDetail; at: number | null; people: { id: number; fullName: string }[] }) {
  const path = `${eventPath(event.id)}/comments${at ? `?at=${at}` : ''}`
  const { data: comments = [] } = useCommentsOf(path)
  return <Section title={`Komentar${at ? ' untuk kejadian ini' : ''} (${comments.length})`}>
    <Comments path={path} comments={comments} people={people} canComment={event.allowed.comment} empty="Belum ada komentar. Tulis rekap hasil rapat atau hal yang perlu ditindaklanjuti di sini." />
  </Section>
}

export default function EventPage() {
  const eventId = Number(useParams().eventId)
  const [params] = useSearchParams()
  const at = Number(params.get('at')) || null
  return <RoomWorkspace>{(room, me) => <Event eventId={eventId} at={at} room={room} me={me} />}</RoomWorkspace>
}
