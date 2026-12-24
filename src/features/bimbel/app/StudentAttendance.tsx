/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { CircleAlert, CircleCheck, ClipboardCheck, Lock, MessageSquarePlus, Minus, MessageSquareText, Plus, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { Combobox } from '@/ui/Combobox'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, queryClient, request, send } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { LESSON_LABEL, TEACHER_DAYS, clock, dateValue, gradeLabel, type Lesson, type LessonDay, type LessonRow, type LessonSaved, type LessonStatus, type LessonStrip, type LessonStudent, type Pack } from '../contract'
import { WEEKDAY_NAMES } from '../settings'
import { addDays, weekdayOf } from '../time'
import { branchParam, useBranch } from './branch'
import { Field } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { PackBadge, Refill, packText, packUntil, refillLabel } from './Packages'

// `Kehadiran siswa` (SPEC 6.14), for the teacher's phone and for the admins. One tap saves. The answer of a write carries
// the student's rows, which replace the ones shown: a class of thirty taps must not load the whole day thirty times.

export const LESSONS_URL = '/api/bimbel/student-attendance'
const STATUSES = Object.keys(LESSON_LABEL) as LessonStatus[]
const TONE: Record<LessonStatus, string> = {
  hadir: 'border-success bg-success text-success-foreground', izin: 'border-warning bg-warning text-warning-foreground', alpa: 'border-destructive bg-destructive text-white',
}

/** Like `request`, without the reload of everything on the page that follows any other write. */
async function write(path: string, method: string, body?: unknown): Promise<LessonSaved> {
  const response = await send(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await response.json().catch(() => null) as (LessonSaved & { error?: string }) | null
  if (!response.ok || !data) throw new RequestError(data?.error || 'Permintaan gagal. Coba lagi.', response.status, data ?? {})
  return data
}

const waits = (row: LessonRow) => row.student !== null && row.enrollmentId !== null && row.lesson === null
const keyOf = (row: LessonRow) => `${row.student?.id ?? `g${row.teacherId}`}|${row.startMin}`
const toMinutes = (time: string) => { const [h, m] = time.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0) }

/** Puts what a write answered in the day and in the mark above it. */
function show(saved: LessonSaved, branchId: number | null) {
  const query = `tanggal=${saved.date}${branchParam(branchId, false)}`
  const day = queryClient.setQueryData<LessonDay>([`${LESSONS_URL}?${query}`], old => old && {
    ...old, rows: [...old.rows.filter(row => row.student?.id !== saved.studentId), ...saved.rows].sort((a, b) => a.startMin - b.startMin || (a.student?.name ?? '').localeCompare(b.student?.name ?? '')),
  })
  if (day) queryClient.setQueryData<LessonStrip>([`${LESSONS_URL}/days${branchParam(branchId)}`], old => old && { ...old, days: old.days.map(item => item.date === saved.date ? { ...item, waiting: day.rows.some(row => waits(row) && !row.extra) } : item) })
}

/** Tells that the lesson just saved is owed. Returns whether it is. */
function owes(saved: LessonSaved, startMin: number, teacher: boolean): boolean {
  const row = saved.rows.find(item => item.startMin === startMin && item.lesson?.effect === 'hutang')
  if (row) toast.message(teacher ? `Tersimpan. Sesi ${row.student!.name} habis, dicatat sebagai hutang sesi.` : `Tersimpan. Paket sesi ${row.student!.name} habis. Tawarkan isi ulang.`)
  return !!row
}

/** What a record did to the student's sessions. */
function Effect({ lesson, pack, teacher }: { lesson: Lesson; pack: Pack | null; teacher: boolean }) {
  const line = (Icon: typeof Lock, text: string, tone = '') => <div className={cn('mt-1 flex items-start gap-1 text-xs text-muted-foreground [&>svg]:mt-0.5 [&>svg]:size-3.5 [&>svg]:shrink-0', tone)}><Icon />{text}</div>
  if (lesson.effect === 'ditagih') return line(Lock, 'Sudah ditagih, tidak bisa diubah')
  if (lesson.effect === 'kunjungan') return line(CircleCheck, 'Dihitung 1 kunjungan', '[&>svg]:text-success')
  if (lesson.effect === 'paket') return line(CircleCheck, 'Memakai 1 sesi', '[&>svg]:text-success')
  if (lesson.effect === 'hutang') return line(CircleAlert, `Hutang sesi, belum tertutup. ${teacher ? 'Tetap tercatat.' : pack?.unpaid ? 'Paket berikutnya belum dibayar.' : 'Tawarkan isi ulang.'}`, 'text-destructive')
  return pack && line(Minus, 'Tidak memakai sesi')
}

function NoteDialog({ row, date, onSaved, onClose }: { row: LessonRow; date: string; onSaved: (saved: LessonSaved) => void; onClose: () => void }) {
  const lesson = row.lesson!
  const [busy, setBusy] = useState(false)
  async function remove() {
    setBusy(true)
    try { onSaved(await write(`${LESSONS_URL}/${lesson.id}`, 'DELETE')); toast.success(lesson.effect === 'paket' ? 'Kehadiran dihapus. Sesinya kembali.' : 'Kehadiran dihapus.'); onClose() } catch (error) { toast.error((error as Error).message); setBusy(false) }
  }
  return (
    <FormDialog title={row.student!.name} description={`${fullDate(date)}, ${clock(row.startMin)} · ${LESSON_LABEL[lesson.status]}`} submit="Simpan" busyLabel="Menyimpan…" canSubmit={!busy} onClose={onClose}
      onSubmit={async (data) => { onSaved(await write(`${LESSONS_URL}/${lesson.id}`, 'PATCH', { note: data.get('note') })); onClose() }}>
      <Field label="Catatan" htmlFor="la-note"><Textarea id="la-note" name="note" maxLength={200} defaultValue={lesson.note} placeholder="Materi, alasan izin, atau hal lain" /></Field>
      <Button type="button" variant="ghost" className="justify-self-start text-destructive" disabled={busy} onClick={() => void remove()}>Hapus kehadiran ini</Button>
    </FormDialog>
  )
}

/** A lesson outside the schedule, or a student of a group session, whose hour and teacher are then known. */
function ExtraDialog({ group, date: day, branchId, teacher, today, onSaved, onClose }: { group: LessonRow | null; date: string; branchId: number | null; teacher: boolean; today: string; onSaved: (saved: LessonSaved) => void; onClose: () => void }) {
  const [date, setDate] = useState(day)
  const [student, setStudent] = useState<{ value: string; label: string; name: string } | null>(null)
  const [program, setProgram] = useState('')
  const [status, setStatus] = useState<LessonStatus>('hadir')
  const url = (q: string) => `${LESSONS_URL}/students?tanggal=${date}&q=${encodeURIComponent(q)}${branchParam(branchId, false)}`
  // What the student can attend depends on the day, which can still change.
  const found = useQuery<{ items: LessonStudent[] }>({ queryKey: [url(student?.name ?? '')], enabled: student !== null && dateValue(date) !== null })
  const programs = found.data?.items.find(item => String(item.id) === student?.value)?.programs ?? []
  const enrollmentId = programs.some(item => String(item.enrollmentId) === program) ? program : String(programs[0]?.enrollmentId ?? '')
  return (
    <FormDialog title={group ? 'Tambah siswa ke sesi kelompok' : 'Sesi tambahan'} description={group ? 'Jadwalnya tidak menyebut nama siswa, jadi catat satu per satu.' : 'Catat kehadiran di luar jadwal mingguan.'}
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={!!enrollmentId} onClose={onClose}
      onSubmit={async (data) => {
        const saved = await write(LESSONS_URL, 'POST', { enrollmentId: Number(enrollmentId), date, startMin: data.get('start') ? toMinutes(String(data.get('start'))) : null, status, note: data.get('note'), teacherId: group?.teacherId, fresh: true })
        if (!owes(saved, toMinutes(String(data.get('start'))), teacher)) toast.success('Kehadiran tersimpan.')
        onSaved(saved); onClose()
      }}>
      <Field label="Siswa" htmlFor="le-student">
        <Combobox id="le-student" aria-label="Siswa" value={student} placeholder="Cari nama siswa" onChange={option => setStudent(option as typeof student)}
          search={async q => (await request<{ items: LessonStudent[] }>(url(q))).items.map(item => ({ value: String(item.id), label: `${item.name}, ${gradeLabel(item.grade)}`, name: item.name }))} />
      </Field>
      {student && found.data && (programs.length === 0 ? <p className="text-sm text-warning">Siswa tidak ikut program di tanggal ini.</p> : (
        <Field label="Program" htmlFor="le-program">
          <Select value={enrollmentId} onValueChange={setProgram}><SelectTrigger id="le-program" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{programs.map(item => <SelectItem key={item.enrollmentId} value={String(item.enrollmentId)}>{item.name}{item.pack && ` (${packText(item.pack).toLowerCase()})`}</SelectItem>)}</SelectContent></Select>
        </Field>
      ))}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tanggal" htmlFor="le-date"><Input id="le-date" type="date" required value={date} max={today} min={teacher ? addDays(today, -TEACHER_DAYS) : undefined} onChange={event => setDate(event.target.value)} /></Field>
        <Field label="Jam mulai" htmlFor="le-start"><Input id="le-start" name="start" type="time" required defaultValue={group ? clock(group.startMin).replace('.', ':') : ''} /></Field>
      </div>
      <Field label="Kehadiran" htmlFor="le-status">
        <Select value={status} onValueChange={value => setStatus(value as LessonStatus)}><SelectTrigger id="le-status" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{STATUSES.map(key => <SelectItem key={key} value={key}>{LESSON_LABEL[key]}</SelectItem>)}</SelectContent></Select>
      </Field>
      <Field label="Catatan" htmlFor="le-note"><Input id="le-note" name="note" maxLength={200} /></Field>
    </FormDialog>
  )
}

function Row({ row, teacher, busy, onTap, onProgram, onNote, onAdd, onRefill }: { row: LessonRow; teacher: boolean; busy: LessonStatus | null; onTap: (status: LessonStatus) => void; onProgram: (enrollmentId: number) => void; onNote: () => void; onAdd: () => void; onRefill: (enrollmentId: number) => void }) {
  const { student, lesson } = row, locked = lesson?.effect === 'ditagih'
  const who = teacher ? '' : row.teacherName ?? 'Tanpa guru'
  const time = <div className="shrink-0 text-xs text-muted-foreground tabular-nums md:w-28 md:text-sm md:text-foreground">{clock(row.startMin)}{row.endMin !== null && `–${clock(row.endMin)}`}{row.extra && <span className="ml-2 text-xs text-muted-foreground md:ml-0 md:block">Tambahan</span>}</div>
  const shell = 'flex flex-col gap-2.5 p-3 md:flex-row md:items-center md:p-4', head = 'flex min-w-0 flex-1 flex-col gap-0.5 md:flex-row md:items-baseline md:gap-3'
  if (!student) return (
    <li className={shell}>
      <div className={head}>{time}<div className="min-w-0 flex-1"><div className="font-medium">Sesi kelompok</div><div className="text-xs text-muted-foreground">{who && `${who} · `}Jadwalnya tidak menyebut nama siswa.</div></div></div>
      <Button variant="outline" className="h-11 md:h-9" onClick={onAdd}><UserPlus />Tambah siswa</Button>
    </li>
  )
  const name = teacher ? <span className="font-medium">{student.name}</span> : <Link className="font-medium hover:underline" to={`/app/siswa/${student.id}`}>{student.name}</Link>
  if (row.enrollmentId === null) return (
    <li className={shell}><div className={head}>{time}<div className="min-w-0 flex-1">{name}<div className="text-xs text-muted-foreground">{row.onLeave ? 'Sedang cuti' : 'Tidak ikut program di tanggal ini'}</div></div></div></li>
  )
  const chosen = busy ?? lesson?.status
  const program = row.programs.find(item => item.enrollmentId === row.enrollmentId), pack = program?.pack ?? null
  return (
    <li className={shell} aria-busy={busy !== null}>
      <div className={head}>{time}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 md:justify-start"><span className="min-w-0">{name}</span>{pack && <PackBadge pack={pack} />}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {row.programs.length > 1 && !locked ? (
              <Select value={String(row.enrollmentId)} onValueChange={value => onProgram(Number(value))} disabled={busy !== null}>
                <SelectTrigger size="sm" className="max-w-full text-xs" aria-label={`Program ${student.name}`}><SelectValue /></SelectTrigger>
                <SelectContent>{row.programs.map(item => <SelectItem key={item.enrollmentId} value={String(item.enrollmentId)}>{item.name}</SelectItem>)}</SelectContent>
              </Select>
            ) : <span>{program?.name}</span>}
            {(who || pack?.until) && <span>{[who, pack && packUntil(pack)].filter(Boolean).join(' · ')}</span>}
          </div>
          {lesson && <Effect lesson={lesson} pack={pack} teacher={teacher} />}
          {lesson?.note && <div className="mt-1 text-xs wrap-anywhere italic">“{lesson.note}”</div>}
          {pack?.refill && pack.left === 0 && <Button size="sm" variant="outline" className="mt-2" onClick={() => onRefill(row.enrollmentId!)}><Plus />{refillLabel(pack)}</Button>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <div className="grid flex-1 grid-cols-3 gap-1.5 md:w-60 md:flex-none" role="group" aria-label={`Kehadiran ${student.name}`}>
          {STATUSES.map(key => <button key={key} type="button" aria-pressed={chosen === key} disabled={locked || busy !== null} onClick={() => onTap(key)}
            className={cn('h-11 rounded-md border text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60 md:h-9', chosen === key ? TONE[key] : 'bg-background hover:bg-accent')}>{LESSON_LABEL[key]}</button>)}
        </div>
        <Button variant="ghost" size="icon" className="size-11 shrink-0 md:size-9" disabled={!lesson || locked} aria-label={`Catatan ${student.name}`} title={lesson ? 'Catatan' : 'Catat kehadirannya dulu'} onClick={onNote}>{lesson?.note ? <MessageSquareText /> : <MessageSquarePlus />}</Button>
      </div>
    </li>
  )
}

export default function StudentAttendance() {
  const { me, pusat, branchId, branch } = useBranch()
  const defaults = useDefaults()
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState<Record<string, LessonStatus>>({})
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [note, setNote] = useState<LessonRow | null>(null)
  const [refilling, setRefilling] = useState<number | null>(null)
  const [extra, setExtra] = useState<{ group: LessonRow | null } | null>(null)
  const teacher = me?.role === 'guru', allowed = !!me?.role
  const date = dateValue(params.get('tanggal')) ?? defaults?.today
  const strip = useQuery<LessonStrip>({ queryKey: [`${LESSONS_URL}/days${branchParam(branchId)}`], enabled: allowed, staleTime: 60_000 })
  const query = useQuery<LessonDay>({ queryKey: [`${LESSONS_URL}?tanggal=${date}${branchParam(branchId, false)}`], enabled: allowed && !!date })
  if (!me || !defaults || !date) return allowed || !me ? <Skeleton className="h-60 w-full" /> : <EmptyState icon={ClipboardCheck} title="Halaman ini bukan untuk Anda" />

  const go = (to: string) => { const next = new URLSearchParams(params); if (to === defaults.today) next.delete('tanggal'); else next.set('tanggal', to); setParams(next, { replace: true }) }
  const saved = (answer: LessonSaved) => show(answer, branchId)
  const rows = (query.data?.rows ?? []).map(row => ({ ...row, enrollmentId: row.lesson ? row.enrollmentId : picked[`${date}|${keyOf(row)}`] ?? row.enrollmentId }))
  const can = rows.filter(row => row.student && row.enrollmentId !== null), done = can.filter(row => row.lesson).length

  /** Runs one write for a row; its buttons wait for the answer. */
  async function save(row: LessonRow, status: LessonStatus, work: () => Promise<LessonSaved>) {
    const key = keyOf(row)
    setBusy(old => ({ ...old, [key]: status }))
    try {
      const answer = await work()
      saved(answer)
      if (row.lesson?.effect !== 'hutang') owes(answer, row.startMin, teacher)
    } catch (error) {
      toast.error((error as Error).message)
      // Somebody else changed it, or it no longer may: show what is there. After a lost connection the tap can be repeated.
      if (error instanceof RequestError) void query.refetch()
    } finally { setBusy(({ [key]: _, ...rest }) => rest) }
  }
  const tap = (row: LessonRow, status: LessonStatus) => row.lesson?.status === status ? undefined : void save(row, status, () => write(LESSONS_URL, 'POST', { enrollmentId: row.enrollmentId, date, startMin: row.startMin, status }))
  const program = (row: LessonRow, enrollmentId: number) => row.lesson ? void save(row, row.lesson.status, () => write(`${LESSONS_URL}/${row.lesson!.id}`, 'PATCH', { enrollmentId })) : setPicked(old => ({ ...old, [`${date}|${keyOf(row)}`]: enrollmentId }))
  const heading = `${date === defaults.today ? 'Hari ini, ' : ''}${WEEKDAY_NAMES[weekdayOf(date)]}, ${date.slice(0, 4) === defaults.today.slice(0, 4) ? fullDate(date).slice(0, -5) : fullDate(date)}`

  return (
    <div className="space-y-4">
      <PageHeader title="Kehadiran siswa" description={teacher ? `Satu ketukan langsung tersimpan. Bisa diisi atau dibetulkan sampai ${TEACHER_DAYS} hari ke belakang.` : pusat && !branch ? 'Semua cabang.' : branch?.name}
        actions={!teacher && <label className="flex items-center gap-2 text-sm text-muted-foreground">Tanggal lain<Input type="date" className="w-auto" value={date} max={defaults.today} onChange={event => { const to = dateValue(event.target.value); if (to) go(to) }} /></label>} />
      {!strip.data ? <Skeleton className="h-14 w-full" /> : (
        <div className="grid grid-cols-8 gap-1" role="group" aria-label="Pilih hari">
          {strip.data.days.map((day) => {
            const on = day.date === date
            return (
              <button key={day.date} type="button" aria-pressed={on} aria-label={`${fullDate(day.date)}${day.waiting ? ', ada yang belum dicatat' : ''}`} onClick={() => go(day.date)}
                className={cn('flex min-h-14 flex-col items-center justify-center rounded-lg border py-1 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', on ? 'border-primary bg-primary text-primary-foreground' : day.lessons ? 'bg-card hover:bg-accent' : 'border-transparent text-muted-foreground hover:bg-accent')}>
                <span>{WEEKDAY_NAMES[weekdayOf(day.date)]!.slice(0, 3)}</span><span className="text-sm font-semibold tabular-nums">{Number(day.date.slice(8))}</span>
                <span className={cn('size-1.5 rounded-full', !day.waiting ? 'bg-transparent' : on ? 'bg-primary-foreground' : 'bg-warning')} />
              </button>
            )
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0"><h2 className="font-medium">{heading}</h2>
          {query.data && <p className="text-sm text-muted-foreground">{can.length ? `${done} dari ${can.length} siswa sudah dicatat` : rows.length ? rows.some(row => !row.student) ? 'Belum ada siswa yang dicatat.' : 'Tidak ada siswa yang perlu dicatat.' : defaults.weekdays.includes(weekdayOf(date)) ? 'Tidak ada sesi di jadwal.' : 'Bukan hari belajar.'}</p>}</div>
        {(teacher || branchId !== null) && <Button variant="outline" className="h-11 shrink-0 md:h-9" onClick={() => setExtra({ group: null })}><Plus />Sesi tambahan</Button>}
      </div>
      {query.isError ? <Alert variant="destructive"><AlertDescription>{query.error.message}</AlertDescription></Alert> : !query.data ? <Skeleton className="h-60 w-full" /> : rows.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card">
          {rows.map(row => <Row key={keyOf(row)} row={row} teacher={teacher} busy={busy[keyOf(row)] ?? null} onTap={status => tap(row, status)} onProgram={id => program(row, id)} onNote={() => setNote(row)} onAdd={() => setExtra({ group: row })} onRefill={setRefilling} />)}
        </ul>
      )}
      {note && <NoteDialog row={note} date={date} onSaved={saved} onClose={() => setNote(null)} />}
      {refilling !== null && <Refill enrollmentId={refilling} onClose={() => setRefilling(null)} />}
      {extra && <ExtraDialog group={extra.group} date={date} branchId={branchId} teacher={teacher} today={defaults.today} onSaved={(answer) => { saved(answer); if (answer.date !== date) go(answer.date) }} onClose={() => setExtra(null)} />}
    </div>
  )
}
