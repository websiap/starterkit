/** @jsxImportSource react */
// Beranda: "Perlu perhatianmu", one list of what needs me (SPEC "Beranda"): overdue work, check-in rounds waiting
// for my answer (answered in place), unanswered mentions and replies (answered in place), unread announcements (read or
// 👍 in place), today's events, work due today, unread chats, event invitations. The owner also sees the setup
// checklist.
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, AtSign, BarChart3, Building2, CalendarClock, CalendarDays, CalendarPlus, CalendarRange, CheckCheck, CheckCircle2, Circle, ImageUp, LayoutGrid, Mail, Megaphone, MessageCircleQuestion, Plus, Reply, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { getPublicSettings, updatePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { can } from '../access'
import { TIME_ZONES, type Me } from '../contract'
import type { ConversationSummary, HomeInvite, HomeMention, HomePost, HomeRound, TeamCard, WeekPlan } from '../contract-comm'
import type { EventOccurrence } from '../contract-schedule'
import { TEMPLATES, WORK_STYLES, type MyWork, type WorkStyle } from '../contract-tasks'
import { plainText, richFromText } from '../richtext'
import { AppIdentity } from './AppIdentity'
import { DueBadge } from './board/CardTile'
import { useHome } from './comm'
import { dayKey, greeting } from './format'
import { InviteDialog } from './InviteDialog'
import { QuickCreate } from './QuickCreate'
import { rhythmOf } from './rhythm'
import { refreshMe, useMe, usePrefs } from './me'
import { act, useMyWork } from './tasks'
import { eventHref, timeRange } from './schedule'
import { Loading } from './page'
import { SampleBanner, SampleOffer } from './SampleMark'
import { sendEntry, useSends } from './sends'
import { useCheers } from './reactions'
import { SendFeedback } from './chat/SendFeedback'

function CompanyForm({ me, onDone, onBusyChange }: { me: Me; onDone: () => void; onBusyChange: (busy: boolean) => void }) {
  const client = useQueryClient()
  const [name, setName] = useState(me.company.configured ? me.company.name : '')
  const [timeZone, setTimeZone] = useState(me.company.timeZone)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current || !name.trim()) return
    pending.current = true
    setBusy(true); onBusyChange(true)
    try {
      await request('/api/admin/ruangtim/company', 'POST', { name, timeZone })
      updatePublicSettings({ 'site.title': name.trim() })
      await refreshMe(client)
      toast.success('Profil perusahaan disimpan.')
      onDone()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    finally { pending.current = false; setBusy(false); onBusyChange(false) }
  }
  return <form onSubmit={submit} aria-busy={busy}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
    <div className="space-y-1.5"><Label htmlFor="company-name">Nama perusahaan</Label><Input id="company-name" value={name} onChange={event => setName(event.target.value)} required maxLength={80} placeholder="CV Maju Bersama" autoFocus /></div>
    <div className="space-y-1.5"><Label htmlFor="company-tz">Zona waktu</Label>
      <Select value={timeZone} onValueChange={setTimeZone}><SelectTrigger id="company-tz" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{TIME_ZONES.map(zone => <SelectItem key={zone.value} value={zone.value}>{zone.label}</SelectItem>)}</SelectContent></Select>
    </div>
    <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
    <p className="text-xs text-muted-foreground sm:col-span-3">Nama ini juga menjadi nama aplikasi saat Ruang Tim dipasang di HP. Atur sebelum mengundang tim: aplikasi yang sudah terpasang tidak selalu ikut berubah.</p>
  </fieldset></form>
}

/** "Tim kamu kerja seperti apa?": one room per choice, with its board and two example cards. */
function WorkStylesForm({ onDone, onBusyChange }: { onDone: () => void; onBusyChange: (busy: boolean) => void }) {
  const client = useQueryClient()
  const [styles, setStyles] = useState<WorkStyle[]>(['divisions'])
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current || !styles.length) return
    pending.current = true
    setBusy(true); onBusyChange(true)
    try {
      const made = await act<{ roomIds: number[] }>('/api/admin/ruangtim/work-styles', 'POST', { styles })
      if (!made) return
      await refreshMe(client)
      toast.success(made.roomIds.length ? `${made.roomIds.length} ruang dibuat, lengkap dengan papan tugasnya.` : 'Ruangnya sudah ada.')
      onDone()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memuat ruang.') }
    finally { pending.current = false; setBusy(false); onBusyChange(false) }
  }
  return <form onSubmit={submit} aria-busy={busy}><fieldset disabled={busy} className="space-y-3">
    <p className="text-sm font-medium">Tim kamu kerja seperti apa? <span className="font-normal text-muted-foreground">Pilih satu atau lebih.</span></p>
    <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(WORK_STYLES) as WorkStyle[]).map(style => <label key={style} className="flex items-start gap-2 rounded-md border p-3 text-sm">
      <Checkbox className="mt-0.5" checked={styles.includes(style)} onCheckedChange={on => setStyles(current => on ? [...current, style] : current.filter(s => s !== style))} />
      <span><span className="block font-medium">{WORK_STYLES[style].label}</span><span className="text-xs text-muted-foreground">Ruang "{WORK_STYLES[style].room}" · {TEMPLATES[WORK_STYLES[style].template].label}</span></span>
    </label>)}</div>
    <div className="flex gap-2"><Button type="submit" disabled={!styles.length || busy}>{busy ? 'Membuat…' : 'Buat ruang'}</Button><Button type="button" variant="ghost" disabled={busy} onClick={onDone}>Nanti saja</Button></div>
  </fieldset></form>
}

/** The Super User's first steps; each can be done later, and the card can be closed. */
function SetupChecklist({ me }: { me: Me }) {
  const save = usePrefs()
  const hasRooms = me.rooms.some(room => room.kind !== 'hq')
  const [step, setStep] = useState<'company' | 'app' | 'styles' | null>(!me.company.configured ? 'company' : !hasRooms ? 'styles' : null)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const onBusyChange = (next: boolean) => { pending.current = next; setBusy(next) }
  const hasLogo = (getPublicSettings()['ruangtim.logo'] ?? 0) !== 0
  // "Nanti saja" on the logo step counts as done (kept with the seen tips, so it needs no setting of its own).
  const logoSkipped = me.prefs.tipsSeen.includes('setup-logo')
  const [inviting, setInviting] = useState(false)
  const steps = [
    { done: me.company.configured, label: 'Isi nama perusahaan dan zona waktu' },
    { done: hasLogo || logoSkipped, label: hasLogo || !logoSkipped ? 'Pasang logo untuk ikon aplikasi (boleh dilewati)' : 'Logo dilewati: bisa dipasang nanti di Logo & aplikasi' },
    { done: hasRooms, label: 'Pilih cara kerja tim' },
    { done: me.company.people > 1, label: 'Undang tim' },
  ]
  return <Card className="relative">
    <Button variant="ghost" size="icon" disabled={busy} className="absolute top-3 right-3" aria-label="Tutup daftar persiapan" onClick={async () => {
      if (pending.current) return
      onBusyChange(true)
      try { await save({ setupDismissed: true }) }
      catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menutup daftar persiapan.') }
      finally { onBusyChange(false) }
    }}><X /></Button>
    <CardHeader className="pr-14"><CardTitle>Siapkan ruang kerja</CardTitle><CardDescription>Beberapa langkah singkat. Isi logo sebelum mengundang tim.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      <ol className="space-y-2">{steps.map(item => <li key={item.label} className="flex items-center gap-2 text-sm">
        {item.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />}
        <span className={item.done ? 'text-muted-foreground' : ''}>{item.label}</span>
      </li>)}</ol>
      {step === 'company' && <CompanyForm me={me} onBusyChange={onBusyChange} onDone={() => setStep('app')} />}
      {step === 'app' && <AppIdentity onBusyChange={onBusyChange} onDone={() => { if (!hasLogo) void save({ tipSeen: 'setup-logo' }).catch(error => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan persiapan.')); setStep(hasRooms ? null : 'styles') }} />}
      {step === 'styles' && <WorkStylesForm onBusyChange={onBusyChange} onDone={() => setStep(null)} />}
      {/* Any step: trying with sample data first is the alternative to setting up for real. */}
      {me.company.people === 1 && !hasRooms && <SampleOffer me={me} />}
      {step === null && <div className="flex flex-wrap gap-2">
        <Button onClick={() => setInviting(true)}><UserPlus />Undang tim</Button>
        {!hasRooms && <Button variant="outline" onClick={() => setStep('styles')}><LayoutGrid />Pilih cara kerja tim</Button>}
        <Button variant="outline" onClick={() => setStep('company')}><Building2 />Ubah profil perusahaan</Button>
        <Button variant="outline" onClick={() => setStep('app')}><ImageUp />Logo & aplikasi</Button>
      </div>}
    </CardContent>
    <InviteDialog me={me} open={inviting} onOpenChange={setInviting} />
  </Card>
}

type Line = { key: string; icon: typeof AlertTriangle; tone: string; title: string; detail: string; to: string }

/** Task lines: overdue work and work due today (Tugas Saya's query). */
function taskLines(work: MyWork, timeZone: string, now = Date.now()): { overdue: Line[]; today: Line[] } {
  const today = dayKey(now, timeZone)
  const rows = [
    ...work.cards.map(card => ({ name: card.name, dueAt: card.dueAt, to: `/app/ruang/${card.roomId}/tugas?kartu=${card.id}` })),
    ...work.items.map(item => ({ name: item.name, dueAt: item.dueAt, to: `/app/ruang/${item.roomId}/tugas?kartu=${item.cardId}` })),
  ]
  const overdue = rows.filter(row => row.dueAt !== null && row.dueAt < now)
  const dueToday = rows.filter(row => row.dueAt !== null && row.dueAt >= now && dayKey(row.dueAt, timeZone) === today)
  const line = (key: string, list: typeof rows, icon: Line['icon'], tone: string, title: string): Line[] => list.length ? [{
    key, icon, tone, title, detail: list.slice(0, 3).map(row => row.name).join(' · ') + (list.length > 3 ? ` · +${list.length - 3}` : ''),
    to: list.length === 1 ? list[0]!.to : '/app/tugas-saya',
  }] : []
  return {
    overdue: line('overdue', overdue, AlertTriangle, 'text-destructive', `${overdue.length} tugas terlambat`),
    today: line('today', dueToday, CalendarClock, 'text-amber-600', `${dueToday.length} tugas tenggat hari ini`),
  }
}

function Row({ icon: Icon, tone, title, detail, children, below }: { icon: typeof AlertTriangle; tone: string; title: ReactNode; detail?: ReactNode; children?: ReactNode; below?: ReactNode }) {
  return <li className="px-3 py-3">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
      <Icon className={cn('size-5 shrink-0', tone)} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {detail && <p className="truncate text-sm text-muted-foreground">{detail}</p>}
      </div>
      <div className="flex shrink-0 gap-1.5">{children}</div>
    </div>
    {below}
  </li>
}

function TaskRow({ line }: { line: Line }) {
  return <Row icon={line.icon} tone={line.tone} title={line.title} detail={line.detail}><Button asChild size="sm" variant="outline"><Link to={line.to}>Buka</Link></Button></Row>
}

/** A mention or a reply to answer in place: a comment in its thread, or a chat reply. */
function MentionRow({ mention, onOpen, onClose }: { mention: HomeMention; onOpen: () => void; onClose: () => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const version = useRef(0)
  const submitted = useRef(-1)
  const reply = mention.reply
  const plural = { card: 'cards', post: 'posts', doc: 'docs', event: 'events', checkin_answer: 'checkin-answers' } as const
  const path = !reply ? '' : reply.type === 'message' ? `/api/ruangtim/conversations/${reply.conversationId}/messages`
    : `/api/ruangtim/${plural[reply.targetType]}/${reply.targetId}/comments${reply.occurrenceAt ? `?at=${reply.occurrenceAt}` : ''}`
  const pending = useSends(path).filter(send => reply?.type === 'message'
    ? send.content.kind === 'message' && send.content.replyTo?.id === reply.messageId
    : reply?.type === 'comment' && send.content.kind === 'comment' && send.content.parentId === reply.parentId)
  function send(event: FormEvent) {
    event.preventDefault()
    const value = text.trim()
    if (!reply || !value || submitted.current === version.current) return
    try {
      if (reply.type === 'comment') {
        const content = richFromText(value)
        if (!content) return
        sendEntry(path, { kind: 'comment', content, parentId: reply.parentId })
      } else {
        sendEntry(path, { kind: 'message', text: value, mentions: [], replyTo: { id: reply.messageId, authorName: null, text: mention.quote, deleted: false } })
      }
      submitted.current = version.current
      setText(''); setError(null)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal mengirim. Draf tetap di sini.') }
  }
  return <Row icon={AtSign} tone="text-primary" title={mention.text} detail={mention.quote ? `“${mention.quote}”` : undefined}
    below={<div className="space-y-2 pl-8">
      {pending.map(send => <div key={send.clientId} className="mt-2 space-y-1 rounded-md border border-dashed px-3 py-2">
        <p className="whitespace-pre-wrap break-words text-sm">{send.content.kind === 'comment' ? plainText(send.content.content) : send.content.text}</p>
        <SendFeedback send={send} />
      </div>)}
      {open && <form onSubmit={send} className="mt-2 space-y-1.5">
        <div className="flex gap-2">
          <Textarea value={text} onChange={event => { version.current++; setText(event.target.value); setError(null) }} rows={2} autoFocus placeholder="Tulis balasan…" aria-label="Balasan" className="min-h-0 flex-1"
            onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send(event) }} />
          <Button type="submit" size="sm" disabled={!text.trim()}>Kirim</Button>
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </form>}
    </div>}>
    {mention.reply && !open && <Button size="sm" variant="outline" onClick={() => { onOpen(); setOpen(true) }}><Reply />Balas</Button>}
    {open && !text.trim() && !pending.some(send => send.status !== 'confirmed') && <Button size="sm" variant="ghost" onClick={() => { setOpen(false); onClose() }}>Tutup balasan</Button>}
    <Button asChild size="sm" variant="ghost"><Link to={mention.link}>Buka</Link></Button>
  </Row>
}

function PostRow({ post }: { post: HomePost }) {
  const { cheers, toggle } = useCheers('post', post.id, post.cheered ? [{ content: '👍', count: 1, mine: true, names: [] }] : [])
  async function thumbsUp() {
    if (!cheers.length && !await toggle('👍')) return
    await act(`/api/ruangtim/posts/${post.id}/read`, 'POST')
  }
  return <Row icon={Megaphone} tone="text-sky-600" title={`Pengumuman belum dibaca: ${post.title}`} detail={`${post.roomName}${post.author ? ` · ${post.author}` : ''}`}>
    <Button asChild size="sm" variant="outline"><Link to={post.link}>Baca</Link></Button>
    <Button size="sm" variant="outline" aria-pressed={!!cheers.length} aria-label="Beri 👍 dan tandai sudah dibaca" onClick={() => void thumbsUp()}>👍</Button>
  </Row>
}

/** A check-in round waiting for my answer: answered in place. */
function RoundRow({ round }: { round: HomeRound }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)
  const submitting = useRef(false)
  async function send(event: FormEvent) {
    event.preventDefault()
    if (!text.trim() || submitting.current || sent) return
    submitting.current = true
    setFailed(false)
    setBusy(true)
    const ok = await act(`/api/ruangtim/checkin-rounds/${round.roundId}/answers`, 'POST', { body: richFromText(text.trim()) })
    submitting.current = false
    setBusy(false)
    if (ok) { setSent(true); toast.success('Jawaban terkirim.') }
    else setFailed(true)
  }
  const link = `/app/ruang/${round.roomId}/pertanyaan/${round.checkinId}`
  return <Row icon={MessageCircleQuestion} tone="text-emerald-600" title={`Pertanyaan menunggu: “${round.question}”`} detail={round.roomName}
    below={open && (busy || sent ? <div className="mt-2 space-y-1 pl-8" aria-busy={busy}>
      <p className="whitespace-pre-wrap text-sm">{text}</p>
      <p role="status" className="text-xs text-muted-foreground">{busy ? 'Mengirim jawaban…' : 'Jawaban tersimpan.'}</p>
    </div> : <form onSubmit={send} className="mt-2 flex flex-wrap gap-2 pl-8">
      {failed && <p role="alert" className="w-full text-xs text-destructive">Jawaban belum terkonfirmasi. Draf tetap tersedia; periksa jawaban sebelum mengirim lagi.</p>}
      <Textarea value={text} onChange={event => setText(event.target.value)} rows={3} autoFocus placeholder="Tulis jawabanmu…" aria-label="Jawaban" className="min-h-0 flex-1"
        onKeyDown={event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void send(event) }} />
      <Button type="submit" size="sm" disabled={!text.trim()}>Kirim</Button>
    </form>)}>
    {!open && <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Jawab</Button>}
    <Button asChild size="sm" variant="ghost"><Link to={link}>Buka</Link></Button>
  </Row>
}

function EventRow({ event, timeZone }: { event: EventOccurrence; timeZone: string }) {
  const started = event.start <= Date.now()
  return <Row icon={CalendarDays} tone="text-indigo-600" title={`${started ? 'Sedang berlangsung' : `Hari ini ${timeRange(event, timeZone)}`} · ${event.title}`}
    detail={`${event.roomName}${event.location ? ` · ${event.location}` : ''}`}>
    {/^https?:\/\//i.test(event.location) && <Button asChild size="sm" variant="outline"><a href={event.location} target="_blank" rel="noopener noreferrer">Gabung</a></Button>}
    <Button asChild size="sm" variant="outline"><Link to={eventHref(event.roomId, event.eventId, event.repeating ? event.start : null)}>Buka</Link></Button>
  </Row>
}

function InviteRow({ invite }: { invite: HomeInvite }) {
  return <Row icon={CalendarPlus} tone="text-indigo-600" title={invite.text}><Button asChild size="sm" variant="outline"><Link to={invite.link}>Buka</Link></Button></Row>
}

function ChatRow({ chat }: { chat: ConversationSummary }) {
  return <Row icon={Mail} tone="text-violet-600" title={`${chat.unread} pesan belum dibaca`} detail={chat.kind === 'room' ? `Chat ${chat.title}` : `Pesan pribadi dari ${chat.title}`}>
    <Button asChild size="sm" variant="outline"><Link to={chat.kind === 'room' ? `/app/ruang/${chat.roomId}/chat` : `/app/pesan/${chat.id}`}>Buka</Link></Button>
  </Row>
}

/** Leaders: overdue cards of other people in their rooms, first in the list; the cards unfold in place. */
function TeamOverdueRow({ cards, timeZone }: { cards: TeamCard[]; timeZone: string }) {
  const [open, setOpen] = useState(false)
  return <Row icon={AlertTriangle} tone="text-destructive" title={`${cards.length}${cards.length >= 50 ? '+' : ''} tugas tim terlambat`}
    detail={cards.slice(0, 3).map(card => `${card.name} (${card.owners.join(', ')})`).join(' · ') + (cards.length > 3 ? ` · +${cards.length - 3}` : '')}
    below={open && <ul className="mt-2 divide-y rounded-md border sm:ml-8">{cards.map(card => <li key={card.id}>
      <Link to={`/app/ruang/${card.roomId}/tugas?kartu=${card.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent/50">
        <span className="min-w-0 flex-1"><span className="block truncate">{card.name}</span><span className="block truncate text-xs text-muted-foreground">{card.owners.join(', ')} · {card.roomName}</span></span>
        <DueBadge dueAt={card.dueAt} open timeZone={timeZone} className="shrink-0" />
      </Link>
    </li>)}</ul>}>
    <Button size="sm" variant="outline" onClick={() => setOpen(!open)}>{open ? 'Tutup' : 'Lihat'}</Button>
  </Row>
}

const SHORT_DAY = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const shortDay = (key: string) => SHORT_DAY.format(Date.parse(`${key}T00:00:00Z`))

/** "Rencana minggu ini": every member of the rooms I lead with their cards due this week; who has none stands out. */
function WeekPlanCard({ me, onClose }: { me: Me; onClose?: () => void }) {
  const { data: plan } = useQuery<WeekPlan>({ queryKey: ['/api/ruangtim/home/week'] })
  const [creating, setCreating] = useState<{ roomId: number; memberId: number } | null>(null)
  const empty = plan?.rooms.flatMap(room => room.people.filter(person => !person.week.length)).length ?? 0
  return <Card className="relative">
    {onClose && <Button variant="ghost" size="icon" className="absolute top-3 right-3" aria-label="Tutup rencana minggu ini" onClick={onClose}><X /></Button>}
    <CardHeader className="pr-14">
      <CardTitle className="flex items-center gap-2"><CalendarRange className="size-5" />Rencana minggu ini</CardTitle>
      <CardDescription>{plan ? `${shortDay(plan.from)} – ${shortDay(plan.to)}. ` : ''}Pastikan setiap orang tahu apa yang dikerjakan minggu ini.{empty > 0 && ` ${empty} orang belum punya tugas.`}</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      {!plan ? <div className="h-24 animate-pulse rounded-md bg-muted/40" />
        : !plan.rooms.length ? <p className="text-sm text-muted-foreground">Kamu belum memimpin ruang tim atau proyek.</p>
        : plan.rooms.map(room => <section key={room.id} className="space-y-1.5" aria-label={room.name}>
          <h3 className="text-sm font-semibold"><Link to={`/app/ruang/${room.id}/tugas`} className="hover:underline">{room.name}</Link></h3>
          <ul className="divide-y rounded-md border">{room.people.map(person => <li key={person.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm', !person.week.length && 'bg-amber-50 dark:bg-amber-950/40')}>
            <span className="w-36 shrink-0 font-medium">{person.fullName}</span>
            <span className="min-w-0 flex-1">
              {person.week.length
                ? <span className="flex flex-wrap gap-1.5">{person.week.slice(0, 3).map(card => <Link key={card.id} to={`/app/ruang/${room.id}/tugas?kartu=${card.id}`} className="inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-xs hover:bg-accent">
                  <span className="truncate">{card.name}</span><DueBadge dueAt={card.dueAt} open timeZone={me.company.timeZone} className="shrink-0" />
                </Link>)}{person.week.length > 3 && <span className="text-xs text-muted-foreground">+{person.week.length - 3}</span>}</span>
                : <span className="text-amber-800 dark:text-amber-200">Belum ada tugas minggu ini</span>}
              {person.overdue > 0 && <span className="mt-0.5 block text-xs text-destructive">{person.overdue} terlambat dari minggu lalu</span>}
            </span>
            {!person.week.length && <Button size="sm" variant="outline" className="h-7" onClick={() => setCreating({ roomId: room.id, memberId: person.id })}><Plus />Buat tugas</Button>}
          </li>)}</ul>
        </section>)}
    </CardContent>
    <QuickCreate me={me} open={creating !== null} onOpenChange={open => { if (!open) setCreating(null) }} roomId={creating?.roomId} memberIds={creating ? [creating.memberId] : undefined} />
  </Card>
}

/** Friday afternoon: look back at the week in Laporan Kinerja. */
function ReviewCard() {
  return <Card>
    <CardHeader className="flex-row flex-wrap items-center gap-3">
      <BarChart3 className="size-6 text-primary" />
      <div className="min-w-0 flex-1"><CardTitle>Tinjau minggu ini</CardTitle><CardDescription>Siapa yang menyelesaikan tugasnya, siapa yang tertahan, dan apa yang perlu ditindaklanjuti.</CardDescription></div>
      <Button asChild><Link to="/app/laporan?tampilan=tim&periode=minggu-ini">Buka laporan minggu ini</Link></Button>
    </CardHeader>
  </Card>
}

function Attention({ me }: { me: Me }) {
  const { data: work } = useMyWork()
  const { data: feed } = useHome()
  const [answering, setAnswering] = useState<HomeMention[]>([])
  if (!work || !feed) return <Loading className="h-40" />
  const tasks = taskLines(work, me.company.timeZone)
  const mentions = [...feed.mentions, ...answering.filter(mention => !feed.mentions.some(item => item.notificationId === mention.notificationId))]
  const count = (feed.teamOverdue.length ? 1 : 0) + tasks.overdue.length + tasks.today.length + mentions.length + feed.posts.length + feed.chats.length + feed.rounds.length + feed.events.length + feed.invites.length
  if (!count) {
    const next = work.cards.filter(card => card.dueAt !== null).slice(0, 3)
    return <div className="space-y-6">
      <EmptyState icon={CheckCheck} title="Tidak ada yang menunggumu" description="Tugas terlambat, sebutan, pengumuman, dan jadwal hari ini muncul di sini." />
      {next.length > 0 && <section className="space-y-2"><h2 className="text-sm font-medium text-muted-foreground">Berikutnya</h2><ul className="divide-y rounded-lg border">{next.map(card => <li key={card.id}>
        <Link to={`/app/ruang/${card.roomId}/tugas?kartu=${card.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent/50">
          <span className="min-w-0 flex-1 truncate">{card.name} <span className="text-muted-foreground">· {card.roomName}</span></span>
          <DueBadge dueAt={card.dueAt} open timeZone={me.company.timeZone} />
        </Link>
      </li>)}</ul></section>}
    </div>
  }
  return <section className="space-y-2">
    <div className="flex min-h-8 items-center justify-between gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">Perlu perhatianmu</h2>
      {(feed.mentions.length > 0 || feed.posts.length > 0 || feed.invites.length > 0) && <Button variant="ghost" size="sm" onClick={() => void act('/api/ruangtim/home/done', 'POST', undefined, 'Notifikasi dan pengumuman ditandai sudah dibaca.')}><CheckCheck />Tandai semua selesai</Button>}
    </div>
    <ul className="divide-y rounded-lg border">
      {feed.teamOverdue.length > 0 && <TeamOverdueRow cards={feed.teamOverdue} timeZone={me.company.timeZone} />}
      {tasks.overdue.map(line => <TaskRow key={line.key} line={line} />)}
      {feed.rounds.map(round => <RoundRow key={round.roundId} round={round} />)}
      {mentions.map(mention => <MentionRow key={mention.notificationId} mention={mention}
        onOpen={() => setAnswering(list => list.some(item => item.notificationId === mention.notificationId) ? list : [...list, mention])}
        onClose={() => setAnswering(list => list.filter(item => item.notificationId !== mention.notificationId))} />)}
      {feed.posts.map(post => <PostRow key={post.id} post={post} />)}
      {feed.events.map(event => <EventRow key={`${event.eventId}-${event.start}`} event={event} timeZone={me.company.timeZone} />)}
      {tasks.today.map(line => <TaskRow key={line.key} line={line} />)}
      {feed.chats.map(chat => <ChatRow key={chat.id} chat={chat} />)}
      {feed.invites.map(invite => <InviteRow key={invite.notificationId} invite={invite} />)}
    </ul>
  </section>
}

export default function Beranda() {
  const { data: me } = useMe()
  // On Mondays the plan is there by itself; on other days a leader may open it.
  const [planOpen, setPlanOpen] = useState(false)
  if (!me) return null
  const firstName = me.fullName.split(' ')[0]
  // While sample data is there the banner stands in for the setup steps (inviting waits until it is removed).
  const showSetup = can(me.role, 'company.settings') && !me.prefs.setupDismissed && !me.company.sample
  const leader = can(me.role, 'report.others')
  const rhythm = leader ? rhythmOf(Date.now(), me.company.timeZone) : null
  const showPlan = rhythm === 'plan' || planOpen
  return <div className="max-w-3xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{greeting(me.company.timeZone)}, {firstName}</h1>
      <p className="text-sm text-muted-foreground">{new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: me.company.timeZone }).format(Date.now())}</p>
    </div>
    <SampleBanner me={me} />
    {showSetup && <SetupChecklist me={me} />}
    {rhythm === 'review' && <ReviewCard />}
    {showPlan && <WeekPlanCard me={me} onClose={rhythm === 'plan' ? undefined : () => setPlanOpen(false)} />}
    <Attention key={me.id} me={me} />
    {leader && (!showPlan || rhythm !== 'review') && <div className="flex flex-wrap gap-2 text-sm">
      {!showPlan && <Button variant="ghost" size="sm" onClick={() => setPlanOpen(true)}><CalendarRange />Rencana minggu ini</Button>}
      {rhythm !== 'review' && <Button asChild variant="ghost" size="sm"><Link to="/app/laporan?tampilan=tim&periode=minggu-ini"><BarChart3 />Laporan minggu ini</Link></Button>}
    </div>}
  </div>
}
