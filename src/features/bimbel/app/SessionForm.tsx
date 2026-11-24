/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import type { ListPage } from '@/features/list/contract'
import type { Session, Student, Teacher } from '../contract'
import { WEEKDAY_NAMES } from '../settings'
import { Field } from './fields'

const NONE = '_none'
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const toMinutes = (time: string) => { const [h, m] = time.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0) }

/** Create (no `session`) or edit a session of branch `branchId`. The server checks every rule again. */
export function SessionForm({ session, branchId, weekdays, onClose, preset }: { session?: Session; branchId: number; weekdays: number[]; onClose: () => void; preset?: { weekday?: number; teacherId?: number } }) {
  const teachers = useQuery<ListPage<Teacher>>({ queryKey: [`/api/bimbel/teachers?cabang=${branchId}&status=aktif&size=100`] })
  const students = useQuery<ListPage<Student>>({ queryKey: [`/api/bimbel/students?cabang=${branchId}&status=aktif&size=100`] })
  const [teacherId, setTeacherId] = useState(String(session?.teacherId ?? preset?.teacherId ?? ''))
  const [studentId, setStudentId] = useState(session?.studentId ? String(session.studentId) : NONE)
  const [weekday, setWeekday] = useState(String(session?.weekday ?? preset?.weekday ?? weekdays[0] ?? 1))
  const [start, setStart] = useState(toTime(session?.startMin ?? 15 * 60))
  const [end, setEnd] = useState(toTime(session?.endMin ?? 16 * 60))
  const days = [...new Set([...weekdays, ...(session ? [session.weekday] : [])])].sort((a, b) => a - b)

  return (
    <FormDialog title={session ? 'Ubah sesi' : 'Sesi baru'} description="Satu slot mingguan. Guru tidak boleh bentrok di cabang mana pun, begitu pula siswa."
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={!!teacherId} onClose={onClose}
      onSubmit={async () => {
        const body = { teacherId: Number(teacherId), studentId: studentId === NONE ? null : Number(studentId), weekday: Number(weekday), startMin: toMinutes(start), endMin: toMinutes(end) }
        if (session) await request(`/api/bimbel/sessions/${session.id}`, 'PUT', body); else await request(`/api/bimbel/sessions?cabang=${branchId}`, 'POST', body)
        toast.success('Sesi disimpan.')
        onClose()
      }}>
      <Field label="Guru" htmlFor="se-teacher">
        <Select value={teacherId} onValueChange={setTeacherId}>
          <SelectTrigger id="se-teacher" className="w-full"><SelectValue placeholder="Pilih guru" /></SelectTrigger>
          <SelectContent>{teachers.data?.items.map(t => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Siswa" htmlFor="se-student" hint="Kosongkan untuk sesi tanpa siswa tertentu.">
        <Select value={studentId} onValueChange={setStudentId}>
          <SelectTrigger id="se-student" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={NONE}>Tanpa siswa</SelectItem>{students.data?.items.map(s => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Hari" htmlFor="se-day">
        <Select value={weekday} onValueChange={setWeekday}>
          <SelectTrigger id="se-day" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{days.map(day => <SelectItem key={day} value={String(day)}>{WEEKDAY_NAMES[day]}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Mulai" htmlFor="se-start"><Input id="se-start" type="time" min="06:00" max="22:00" value={start} onChange={e => setStart(e.target.value)} required /></Field>
        <Field label="Selesai" htmlFor="se-end"><Input id="se-end" type="time" min="06:00" max="22:00" value={end} onChange={e => setEnd(e.target.value)} required /></Field>
      </div>
    </FormDialog>
  )
}
