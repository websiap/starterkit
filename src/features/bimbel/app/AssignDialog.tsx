/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import type { Student, Teacher } from '../contract'
import { Field } from './fields'

/** Picks a teacher for one student among the active teachers of the student's branch who teach the level. The server checks again. */
export function AssignDialog({ student, onClose }: { student: Student; onClose: () => void }) {
  const query = useQuery<{ items: Teacher[] }>({ queryKey: [`/api/bimbel/teachers?cabang=${student.branchId}&status=aktif&size=100`] })
  const teachers = (query.data?.items ?? []).filter(teacher => teacher.levels.includes(student.level))
  const [teacherId, setTeacherId] = useState(student.teacherId ? String(student.teacherId) : '')
  return (
    <FormDialog title={`Guru untuk ${student.name}`} description={`Jenjang ${student.level}. Hanya guru yang mengajar jenjang ini di cabang ${student.branchName} yang tampil.`}
      submit="Tugaskan" busyLabel="Menugaskan…" canSubmit={!!teacherId && Number(teacherId) !== student.teacherId} onClose={onClose}
      onSubmit={async () => { await request(`/api/bimbel/students/${student.id}/teacher`, 'PUT', { teacherId: Number(teacherId) }); toast.success('Guru ditugaskan.'); onClose() }}>
      <Field label="Guru" htmlFor="as-teacher" hint={query.isLoading ? 'Memuat…' : teachers.length === 0 ? 'Belum ada guru yang cocok.' : undefined}>
        <Select value={teacherId} onValueChange={setTeacherId}>
          <SelectTrigger id="as-teacher" className="w-full"><SelectValue placeholder="Pilih guru" /></SelectTrigger>
          <SelectContent>
            {teachers.map(teacher => {
              const full = teacher.students >= teacher.quota && teacher.id !== student.teacherId
              return <SelectItem key={teacher.id} value={String(teacher.id)} disabled={full}>{teacher.name} ({teacher.students}/{teacher.quota}{full ? ', penuh' : ''})</SelectItem>
            })}
          </SelectContent>
        </Select>
      </Field>
    </FormDialog>
  )
}
