/** @jsxImportSource react */
// One check-in: when it is asked, its recipients, then its rounds, newest first. Each round shows the answers (rich
// text, attachments, cheers, comments) and who has not answered; a recipient answers (or edits their answer) in place.
// Its author and room leaders edit, pause or resume, make it secret or public (with confirmation), and archive it.
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, ChevronLeft, Clock, Lock, LockOpen, MessageSquare, MoreHorizontal, Pause, Pencil, Play, Trash2, Users, ShieldCheck } from 'lucide-react'
import { ItemAccessDialog } from '../ItemAccess'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import type { CheckinAnswer, CheckinDetail, CheckinRound } from '../../contract-schedule'
import type { RichDoc } from '../../richtext'
import { Avatars } from '../board/CardTile'
import { Attachments, Cheers, Comments } from '../card/CardParts'
import { quietPost, useCommentsOf } from '../comm'
import { SensitiveDialog } from '../feedback'
import { dateTimeFormat, dayKey, relativeTime } from '../format'
import { PersonAvatar } from '../people'
import { RichEditor, RichView } from '../RichText'
import { RoomWorkspace } from '../RoomWorkspace'
import { act } from '../tasks'
import { askedWhen, checkinKey, longDay, useCheckin } from '../schedule'
import { CheckinDialog } from './CheckinDialog'

type Mentionable = { id: number; fullName: string }

/** My answer to a round: a new one, or editing mine. */
export function AnswerForm({ roundId, initial, people, onDone, autoFocus = false }: { roundId: number; initial: RichDoc | null; people: Mentionable[]; onDone?: () => void; autoFocus?: boolean }) {
  const [doc, setDoc] = useState<RichDoc | null>(initial)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)
  const submitting = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function send(content = doc) {
    if (!content || submitting.current || sent) return
    submitting.current = true
    setDoc(content)
    setFailed(false)
    setBusy(true)
    const ok = await act(`/api/ruangtim/checkin-rounds/${roundId}/answers`, 'POST', { body: content })
    submitting.current = false
    if (!mounted.current) return
    setBusy(false)
    if (ok) { setSent(true); toast.success(initial ? 'Jawaban disimpan.' : 'Jawaban terkirim.'); onDone?.() }
    else setFailed(true)
  }
  if (busy || sent) return <div className="space-y-1.5" aria-busy={busy}>
    <RichView doc={doc} />
    <p role="status" className="text-xs text-muted-foreground">{busy ? 'Mengirim jawaban…' : 'Jawaban tersimpan.'}</p>
  </div>
  return <div className="space-y-1.5">
    {failed && <p role="alert" className="text-xs text-destructive">Jawaban belum terkonfirmasi. Draf tetap tersedia; periksa jawaban sebelum mengirim lagi.</p>}
    <RichEditor initial={doc} people={people} placeholder="Tulis jawabanmu…" onChange={setDoc} onSubmit={value => void send(value)} autoFocus={autoFocus || failed} className="min-h-20" />
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">Ctrl+Enter untuk kirim</span>
      <span className="flex gap-1.5">
        {initial && onDone && <Button size="sm" variant="ghost" onClick={onDone}>Batal</Button>}
        <Button size="sm" disabled={!doc || busy} onClick={() => void send()}>{busy ? 'Mengirim…' : initial ? 'Simpan' : 'Kirim jawaban'}</Button>
      </span>
    </div>
  </div>
}

function AnswerComments({ answer, people, canComment }: { answer: CheckinAnswer; people: Mentionable[]; canComment: boolean }) {
  const path = `/api/ruangtim/checkin-answers/${answer.id}/comments`
  const { data: comments = [] } = useCommentsOf(path)
  return <div className="mt-3 border-l pl-3"><Comments path={path} comments={comments} people={people} canComment={canComment} empty="Belum ada komentar." /></div>
}

function AnswerItem({ answer, round, detail, room, me, people }: { answer: CheckinAnswer; round: CheckinRound; detail: CheckinDetail; room: Room; me: Me; people: Mentionable[] }) {
  const [editing, setEditing] = useState(false)
  const [comments, setComments] = useState(false)
  const leader = can(room.myRole, 'item.edit')
  const canEdit = answer.mine && detail.allowed.answer
  return <li id={`jawaban-${answer.id}`} className="space-y-2 rounded-lg border p-3">
    <div className="flex items-center gap-2">
      <PersonAvatar id={answer.author?.id ?? 0} name={answer.author?.fullName ?? 'Mantan anggota'} className="size-7" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{answer.author?.fullName ?? 'Mantan anggota'}</p>
        <p className="text-xs text-muted-foreground">{relativeTime(answer.createdAt)}{answer.editedAt ? ' · diubah' : ''}{answer.createdAt - round.opensAt > 24 * 3_600_000 ? ' · terlambat' : ''}</p>
      </div>
      {(canEdit || (leader && !room.archived)) && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label="Aksi jawaban"><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canEdit && <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil />Ubah</DropdownMenuItem>}
          <DropdownMenuItem className="text-destructive" onSelect={() => void act(`/api/ruangtim/checkin-answers/${answer.id}`, 'DELETE', undefined, 'Jawaban dihapus.')}><Trash2 />Hapus</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>
    {editing ? <AnswerForm roundId={round.id} initial={answer.body} people={people} onDone={() => setEditing(false)} autoFocus /> : <RichView doc={answer.body} className="text-[15px]" />}
    {(answer.files.length > 0 || canEdit) && <Attachments files={answer.files} archived={room.archived} canEdit={canEdit} meId={me.id} leader={leader} targetType="checkin_answer" targetId={answer.id} where="jawaban ini" />}
    <div className="flex flex-wrap items-center gap-2">
      <Cheers target="checkin_answer" id={answer.id} cheers={answer.cheers} disabled={!detail.allowed.comment} compact />
      <Button variant="ghost" size="sm" onClick={() => setComments(open => !open)}><MessageSquare />{answer.comments ? `${answer.comments} komentar` : 'Komentar'}</Button>
    </div>
    {comments && <AnswerComments answer={answer} people={people} canComment={detail.allowed.comment} />}
  </li>
}

function RoundView({ round, detail, room, me, people, latest }: { round: CheckinRound; detail: CheckinDetail; room: Room; me: Me; people: Mentionable[]; latest: boolean }) {
  const timeZone = me.company.timeZone
  const mine = round.answers.find(answer => answer.mine)
  const waiting = detail.allowed.answer && !mine && round.missing.some(person => person.id === me.id)
  return <section className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-1.5">
      <h3 className="font-medium capitalize">{longDay(dayKey(round.opensAt, timeZone), timeZone)}</h3>
      <span className="text-sm text-muted-foreground">{round.answers.length} dari {round.answers.length + round.missing.length} menjawab</span>
    </div>
    {waiting && <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
      <p className="text-sm font-medium">{detail.question}</p>
      <AnswerForm roundId={round.id} initial={null} people={people} autoFocus={latest} />
    </div>}
    {round.answers.length > 0 && <ul className="space-y-3">{round.answers.map(answer => <AnswerItem key={answer.id} answer={answer} round={round} detail={detail} room={room} me={me} people={people} />)}</ul>}
    {round.missing.length > 0 && <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      Belum menjawab:
      <Avatars ids={round.missing.map(person => person.id)} people={new Map(round.missing.map(person => [person.id, person.fullName]))} max={8} />
      <span className="truncate">{round.missing.map(person => person.fullName).join(', ')}</span>
    </p>}
  </section>
}

function Checkin({ checkinId, room, me }: { checkinId: number; room: Room; me: Me }) {
  const { data: detail, error } = useCheckin(checkinId)
  const [older, setOlder] = useState<number | null>(null)
  const { data: more } = useQuery<CheckinDetail>({ queryKey: [`${checkinKey(checkinId)}?before=${older}`], enabled: older !== null })
  const [editing, setEditing] = useState(false)
  const [secretChange, setSecretChange] = useState(false)
  const [access, setAccess] = useState(false)
  useEffect(() => { quietPost(`${checkinKey(checkinId)}/read`) }, [checkinId])
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!detail) return <div className="h-40" role="status" aria-label="Memuat" />
  const people = room.members.map(member => ({ id: member.id, fullName: member.fullName }))
  const change = (body: Record<string, unknown>, message: string) => void act(checkinKey(detail.id), 'PATCH', body, message)
  const rounds = [...detail.rounds, ...(more?.rounds ?? [])]
  const hasMore = more ? more.hasMore : detail.hasMore
  return <article className="max-w-3xl space-y-6">
    <div className="space-y-3">
      <Link to={`/app/ruang/${room.id}/pertanyaan`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Semua pertanyaan</Link>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">{detail.secret && <Lock className="size-4 text-muted-foreground" aria-label="Rahasia" />}{detail.question}</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1"><Clock className="size-4" />{askedWhen(detail)}</span>
            <span className="flex items-center gap-1"><Users className="size-4" />{detail.recipients} penerima</span>
            {detail.paused && <Badge variant="secondary"><Pause />Dijeda</Badge>}
            {detail.archived && <Badge variant="outline">Diarsipkan</Badge>}
            {detail.nextRoundAt && <span>Berikutnya {dateTimeFormat(me.company.timeZone).format(detail.nextRoundAt)}</span>}
          </div>
        </div>
        {detail.allowed.edit && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Aksi pertanyaan"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil />Ubah</DropdownMenuItem>
            {detail.paused
              ? <DropdownMenuItem onSelect={() => change({ paused: false }, 'Pertanyaan dilanjutkan.')}><Play />Lanjutkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => change({ paused: true }, 'Pertanyaan dijeda. Tidak ada putaran baru sampai dilanjutkan.')}><Pause />Jeda</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => setAccess(true)}><ShieldCheck />Peran khusus</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setSecretChange(true)}>{detail.secret ? <><LockOpen />Jadikan publik</> : <><Lock />Rahasiakan</>}</DropdownMenuItem>
            <DropdownMenuSeparator />
            {detail.archived
              ? <DropdownMenuItem onSelect={() => change({ archived: false }, 'Pertanyaan dipulihkan.')}><ArchiveRestore />Pulihkan</DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => change({ archived: true }, 'Pertanyaan diarsipkan.')}><Archive />Arsipkan</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
    </div>
    {!rounds.length && <p className="rounded-lg border px-3 py-6 text-center text-sm text-muted-foreground">
      Belum ada putaran. {detail.nextRoundAt ? `Pertanyaan pertama dikirim ${dateTimeFormat(me.company.timeZone).format(detail.nextRoundAt)}.` : ''}
    </p>}
    {rounds.map((round, index) => <RoundView key={round.id} round={round} detail={detail} room={room} me={me} people={people} latest={index === 0} />)}
    {hasMore && <div className="flex justify-center"><Button variant="outline" onClick={() => setOlder(rounds[rounds.length - 1]!.id)}>Putaran sebelumnya</Button></div>}
    <CheckinDialog me={me} open={editing} onOpenChange={setEditing} roomId={room.id} checkin={detail} />
    <ItemAccessDialog type="checkin" id={detail.id} open={access} onOpenChange={setAccess} />
    <SensitiveDialog open={secretChange} onOpenChange={setSecretChange} title={detail.secret ? 'Jadikan pertanyaan publik?' : 'Rahasiakan pertanyaan?'}
      effect={detail.secret ? `Semua anggota ${room.name} akan bisa melihat pertanyaan dan jawabannya.` : `Pertanyaan dan jawabannya hanya akan terlihat oleh ${detail.recipients} penerimanya, pembuatnya, dan Administrator.`}
      action={detail.secret ? 'Jadikan publik' : 'Rahasiakan pertanyaan'}
      onConfirm={async () => { if (await act(checkinKey(detail.id), 'PATCH', { secret: !detail.secret })) { toast.success(detail.secret ? 'Pertanyaan kini publik.' : 'Pertanyaan dirahasiakan.'); setSecretChange(false) } }} />
  </article>
}

export default function CheckinPage() {
  const checkinId = Number(useParams().checkinId)
  return <RoomWorkspace>{(room, me) => <Checkin key={checkinId} checkinId={checkinId} room={room} me={me} />}</RoomWorkspace>
}
