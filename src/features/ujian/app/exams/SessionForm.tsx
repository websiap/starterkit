/** @jsxImportSource react */
// One session in a sheet. Only what every session needs is open; the rest has a button. The notes say at once what the
// chosen time and people mean (SPEC 7).
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Combobox } from '@/ui/Combobox'
import type { ListPage } from '@/features/list/contract'
import { FormSheet } from '@/ui/FormSheet'
import { request, send } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import type { Exam, Group, ParticipantRow, Person, SessionNotes, SessionRow } from '../../contract'
import { defaultEntry } from '../../kinds'
import { copyText, linkOf } from '../Home'
import { useClock, useWords } from '../words'

type Value = { name: string; room: string; date: string; start: string; until: string; end: string; entry: 'registered' | 'open'; groups: number[]; participants: Person[]; proctors: number[]; max_open: string; ask_group: boolean; needsToken: boolean }
const DAY = 86400_000, BUSY_DAY = 600

export function SessionForm({ exam, count, session, makeup, onClose }: { exam: Exam; count: number; session: SessionRow | null; makeup: SessionRow | null; onClose: () => void }) {
  const words = useWords(), who = words.participant.toLowerCase(), clock = useClock(), kind = usePublicSettings()['ujian.kind'], running = session?.phase === 'open', { minutes } = exam.settings
  const [first] = useState((): Value => {
    const tomorrow = clock.instant(clock.local(Date.now() + DAY).date, '07:30')!, start = clock.local(session?.starts_at ?? tomorrow), end = clock.local(session?.ends_at ?? Date.parse(tomorrow) + (minutes + 30) * 60_000), from = session ?? makeup
    return { name: session?.name ?? (makeup ? `Susulan ${makeup.name}`.slice(0, 60) : `Sesi ${count + 1}`), room: from?.room ?? '', date: start.date, start: start.time, until: end.date, end: end.time, entry: session?.entry ?? (makeup ? 'registered' : defaultEntry(kind)),
      groups: session?.groups.map(group => group.id) ?? [], participants: session?.participants.map(({ id, name }) => ({ id, name })) ?? [], proctors: from?.proctors.map(person => person.id) ?? [], max_open: String(session?.max_open ?? 300), ask_group: session?.ask_group ?? true, needsToken: from ? from.token !== null : true }
  })
  const [value, setValue] = useState(first), [busy, setBusy] = useState(false), [error, setError] = useState(''), [far, setFar] = useState(first.until !== first.date), [alone, setAlone] = useState(first.participants.length > 0), [notes, setNotes] = useState<SessionNotes | null>(null)
  const groups = useQuery<{ groups: Group[] }>({ queryKey: ['/api/ujian/groups'] }).data?.groups ?? [], staff = useQuery<{ staff: Person[] }>({ queryKey: ['/api/ujian/staff'] }).data?.staff ?? []
  const change = (patch: Partial<Value>) => { setValue(old => ({ ...old, ...patch })); setError('') }
  const toggle = (key: 'groups' | 'proctors', id: number) => change({ [key]: value[key].includes(id) ? value[key].filter(other => other !== id) : [...value[key], id] })
  const starts_at = clock.instant(value.date, value.start), ends_at = clock.instant(far ? value.until : value.date, value.end), span = starts_at && ends_at ? Math.round((Date.parse(ends_at) - Date.parse(starts_at)) / 60_000) : null
  const people = JSON.stringify({ session: session?.id, entry: value.entry, groups: value.groups, participants: value.participants.map(person => person.id), max_open: Number(value.max_open), starts_at })
  useEffect(() => {
    if (makeup) return
    let current = true
    // Reads only, so not through `request`, which refetches every list after a POST.
    const timer = setTimeout(() => void send(`/api/ujian/exams/${exam.id}/sessions/notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: people }).then(async response => { if (current) setNotes(response.ok ? await response.json() : null) }).catch(() => {}), 250)
    return () => { current = false; clearTimeout(timer) }
  }, [people, exam.id, makeup])

  async function save() {
    if (!starts_at || !ends_at) return setError('Isi waktu mulai dan selesai.')
    setBusy(true); setError('')
    // A session that was made in seconds keeps them: the fields show minutes only.
    const keep = (iso: string, old: string | undefined) => old && Math.floor(Date.parse(old) / 60_000) === Math.floor(Date.parse(iso) / 60_000) ? old : iso
    const body = { name: value.name, room: value.room, entry: value.entry, starts_at: keep(starts_at, session?.starts_at), ends_at: keep(ends_at, session?.ends_at), groups: value.groups, participants: value.participants.map(person => person.id), proctors: value.proctors, max_open: Number(value.max_open), ask_group: value.ask_group, needsToken: value.needsToken }
    try {
      if (session) await request(`/api/ujian/sessions/${session.id}`, 'PUT', body)
      else await request(makeup ? `/api/ujian/sessions/${makeup.id}/makeup` : `/api/ujian/exams/${exam.id}/sessions`, 'POST', body)
      toast.success('Sesi disimpan.'); onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setBusy(false) }
  }
  const search = async (query: string) => (await request<ListPage<ParticipantRow>>(`/api/ujian/participants?status=active&q=${encodeURIComponent(query)}`)).items.filter(person => !value.participants.some(other => other.id === person.id)).map(person => ({ value: String(person.id), label: person.name, hint: person.number, description: person.group_name || undefined }))
  const [tone, timeNote] = span === null ? ['text-muted-foreground', ''] : span <= 0 ? ['text-destructive', 'Waktu selesai harus setelah waktu mulai.'] : span < minutes ? ['text-warning', `Rentang sesi lebih pendek dari durasi ujian. Waktu mengerjakan paling lama ${span} menit, bukan ${minutes}.`]
    : ['text-muted-foreground', `Durasi ujian ${minutes} menit. ${span === minutes ? 'Yang terlambat masuk kehilangan waktu.' : `Boleh terlambat masuk sampai ${span - minutes} menit tanpa kehilangan waktu.`}`]
  const more = (label: string, open: () => void) => <Button type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={open}><Plus />{label}</Button>
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={session ? 'Ubah sesi' : makeup ? 'Sesi susulan' : 'Sesi baru'} description={exam.title} dirty={JSON.stringify(first) !== JSON.stringify(value)} busy={busy} onSubmit={() => void save()}>
    {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
    <div className="grid grid-cols-2 gap-3"><div className="space-y-2"><Label htmlFor="session-name">Nama sesi</Label><Input id="session-name" maxLength={60} value={value.name} onChange={event => change({ name: event.target.value })} /></div><div className="space-y-2"><Label htmlFor="session-room">Ruang</Label><Input id="session-room" maxLength={60} value={value.room} onChange={event => change({ room: event.target.value })} /></div></div>
    <div className="space-y-2"><div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
      <div className="col-span-2 space-y-2 sm:col-span-1"><Label htmlFor="session-date">Tanggal</Label><Input id="session-date" type="date" disabled={running} value={value.date} onChange={event => change({ date: event.target.value, ...(far ? {} : { until: event.target.value }) })} /></div>
      <div className="space-y-2"><Label htmlFor="session-start">Mulai ({clock.zone})</Label><Input id="session-start" type="time" disabled={running} value={value.start} onChange={event => change({ start: event.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor="session-end">Selesai ({clock.zone})</Label><Input id="session-end" type="time" value={value.end} onChange={event => change({ end: event.target.value })} /></div></div>
      {far ? <div className="space-y-2"><Label htmlFor="session-until">Tanggal selesai</Label><Input id="session-until" type="date" className="w-44" value={value.until} onChange={event => change({ until: event.target.value })} /></div> : more('Selesai di hari lain', () => setFar(true))}
      {timeNote && <p className={`text-sm ${tone}`} role="status">{timeNote}</p>}</div>
    <div className="space-y-3"><div className="text-sm font-medium">Siapa yang ikut</div>
      {makeup ? <p className="rounded-lg bg-muted px-3 py-2 text-sm">{makeup.absent.length} {who} yang tidak ikut {makeup.name}: {makeup.absent.join(', ')}.</p> : <>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Cara masuk">{([['registered', `${words.participant} terdaftar`], ['open', 'Siapa saja lewat tautan']] as const).map(([entry, label]) => <button key={entry} type="button" role="radio" aria-checked={value.entry === entry} disabled={running} onClick={() => change({ entry })} className={`min-h-9 rounded-md px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60 ${value.entry === entry ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}>{label}</button>)}</div>
        {value.entry === 'registered' ? <><div className="flex flex-wrap gap-2" role="group" aria-label={words.group}>{groups.map(group => <Chip key={group.id} on={value.groups.includes(group.id)} onClick={() => toggle('groups', group.id)}>{group.name} <span className="opacity-70">{group.participants}</span></Chip>)}{!groups.length && <p className="text-sm text-muted-foreground">Belum ada {words.group.toLowerCase()}. Tambahkan {who} di halaman Peserta, atau pilih satu per satu.</p>}</div>
          {alone ? <div className="space-y-2"><div className="flex flex-wrap gap-1.5">{value.participants.map(person => <Badge key={person.id} variant="secondary" className="h-8 pr-1 text-sm font-normal">{person.name}<Button type="button" variant="ghost" size="icon" className="size-6" aria-label={`Keluarkan ${person.name}`} onClick={() => change({ participants: value.participants.filter(other => other.id !== person.id) })}><X /></Button></Badge>)}</div>
            <Combobox value={null} search={search} placeholder="Cari nama atau nomor" aria-label={`Tambah satu ${who}`} onChange={option => { if (option) change({ participants: [...value.participants, { id: Number(option.value), name: option.label }] }) }} /></div> : more(`Satu ${who}`, () => setAlone(true))}</>
        : <div className="space-y-3 rounded-lg border bg-card p-3 text-sm">{session ? <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-mono text-xs">{linkOf(session.code)}</span><Button type="button" variant="outline" size="sm" onClick={() => void copyText(linkOf(session.code), 'Tautan disalin.')}>Salin</Button></div> : <p className="text-muted-foreground">Tautannya muncul setelah sesi disimpan.</p>}
          <label className="flex items-center gap-2">Paling banyak <Input inputMode="numeric" className="h-8 w-20" value={value.max_open} onChange={event => change({ max_open: event.target.value })} /> {who}</label><label className="flex items-center gap-2"><Checkbox checked={value.ask_group} onCheckedChange={on => change({ ask_group: on === true })} />Tanyakan {words.group.toLowerCase()}</label></div>}
        {notes && notes.taken.length > 0 ? <p className="text-sm text-destructive" role="status">{notes.taken.length} {who} sudah ada di sesi lain ujian ini: {notes.taken.slice(0, 5).join(', ')}{notes.taken.length > 5 && `, dan ${notes.taken.length - 5} lainnya`}.</p> : value.entry === 'registered' && notes && notes.expected > 0 && <p className="text-sm text-muted-foreground" role="status">{notes.expected} {who} ikut sesi ini.</p>}
        {notes && notes.day > BUSY_DAY && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">Hari itu sudah ada sampai {notes.day.toLocaleString('id-ID')} {who} di semua sesi. Paket gratis Cloudflare aman untuk sekitar {BUSY_DAY} per hari. Bagi ke beberapa hari, atau pakai paket berbayar.</p>}</>}</div>
    <div className="space-y-3"><div className="text-sm font-medium">Pengawas</div><div className="flex flex-wrap gap-2" role="group" aria-label="Pengawas">{staff.map(person => <Chip key={person.id} on={value.proctors.includes(person.id)} onClick={() => toggle('proctors', person.id)}>{person.name}</Chip>)}</div></div>
    <label className="flex items-start gap-3"><Checkbox className="mt-0.5" checked={value.needsToken} onCheckedChange={on => change({ needsToken: on === true })} /><span className="text-sm"><b className="block font-medium">Pakai token</b><span className="text-muted-foreground">Kode yang dibacakan pengawas di ruangan, supaya ujian tidak dikerjakan dari luar.</span></span></label>
  </FormSheet>
}
const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => <Button type="button" variant="outline" size="sm" aria-pressed={on} className={`h-9 ${on ? 'border-primary bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary' : 'font-normal'}`} onClick={onClick}>{on && <Check />}{children}</Button>
