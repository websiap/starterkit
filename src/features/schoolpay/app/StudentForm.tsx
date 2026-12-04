/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/ui/components/select'
import { FormSheet } from '@/ui/FormSheet'
import { RequestError, request } from '@/ui/shared'
import type { AcademicYear, SchoolClass, Student } from '../contract'
import { Field } from './fields'

const NONE = '_none'

/** New student (no `student`) or edit. The class is one of the active year, or of the next year for a new registrant. */
export function StudentForm({ student, onClose }: { student?: Student; onClose: () => void }) {
  const classes = useQuery<{ yearId: number | null; items: SchoolClass[] }>({ queryKey: ['/api/schoolpay/classes'] })
  // The next year's classes too: from January new students register for it (UX-IA-REVIEW.md §10.3).
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'] })
  const active = years.data?.items.find(year => year.active)
  const next = active && years.data?.items.find(year => year.startYear === active.startYear + 1)
  const nextClasses = useQuery<{ items: SchoolClass[] }>({ queryKey: [`/api/schoolpay/classes?tahun=${next?.id}`], enabled: !!next })
  const navigate = useNavigate()
  const initial = {
    nis: student?.nis ?? '', name: student?.name ?? '', gender: student?.gender || NONE, guardianName: student?.guardianName ?? '',
    guardianPhone: student?.guardianPhone ?? '', classId: student?.classId ? String(student.classId) : NONE,
  }
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = (key: keyof typeof initial) => (value: string) => setForm(current => ({ ...current, [key]: value }))
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)

  async function submit() {
    setBusy(true); setErrors({})
    try {
      const body = { ...form, gender: form.gender === NONE ? '' : form.gender, classId: form.classId === NONE ? null : Number(form.classId) }
      const saved = student
        ? await request<Student>(`/api/schoolpay/students/${student.id}`, 'PUT', body)
        : await request<Student>('/api/schoolpay/students', 'POST', body)
      const message = student ? 'Data siswa disimpan.' : `${saved.name} ditambahkan.`
      // A student who just got a class this year has no invoices yet: point to their page, where they can be created.
      if (saved.classId !== null && !student?.classId) toast.success(message, { description: 'Tagihannya belum dibuat.', action: { label: 'Buat tagihan', onClick: () => navigate(`/app/siswa/${saved.id}`) } })
      else toast.success(message)
      onClose()
    } catch (error) {
      if (error instanceof RequestError && error.status === 400) setErrors((error.data as { errors?: Record<string, string> }).errors ?? {})
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  const error = (key: string) => errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>
  return (
    <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={student ? `Ubah ${student.name}` : 'Siswa baru'}
      description={next ? `Pilih kelas ${active?.name} untuk siswa yang sedang belajar, atau kelas ${next.name} untuk pendaftar tahun depan.` : 'Kelas yang dipilih adalah kelas di tahun ajaran aktif.'} dirty={dirty} busy={busy} onSubmit={submit} submitLabel={student ? 'Simpan' : 'Tambahkan'}>
      <div className="grid gap-4">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
          <Field label="NIS" htmlFor="st-nis"><Input id="st-nis" value={form.nis} onChange={e => set('nis')(e.target.value)} maxLength={30} required aria-invalid={!!errors.nis} autoComplete="off" />{error('nis')}</Field>
          <Field label="Jenis kelamin" htmlFor="st-gender">
            <Select value={form.gender} onValueChange={set('gender')}>
              <SelectTrigger id="st-gender" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>Tidak diisi</SelectItem><SelectItem value="L">Laki-laki</SelectItem><SelectItem value="P">Perempuan</SelectItem></SelectContent>
            </Select>
          </Field>
        </div>
        <Field label="Nama siswa" htmlFor="st-name"><Input id="st-name" value={form.name} onChange={e => set('name')(e.target.value)} maxLength={120} required aria-invalid={!!errors.name} />{error('name')}</Field>
        <Field label="Kelas" htmlFor="st-class" hint={classes.data?.yearId === null ? 'Belum ada tahun ajaran aktif. Buat di Data sekolah.' : undefined}>
          <Select value={form.classId} onValueChange={set('classId')}>
            <SelectTrigger id="st-class" className="w-full" aria-invalid={!!errors.classId}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Tanpa kelas</SelectItem>
              <SelectGroup>
                {next && <SelectLabel>{active?.name} (aktif)</SelectLabel>}
                {(classes.data?.items ?? []).map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}{next ? ` · ${active?.name}` : ''}</SelectItem>)}
              </SelectGroup>
              {next && (nextClasses.data?.items.length ?? 0) > 0 && (
                <SelectGroup>
                  <SelectLabel>{next.name} (pendaftaran)</SelectLabel>
                  {nextClasses.data!.items.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name} · {next.name}</SelectItem>)}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          {error('classId')}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nama wali" htmlFor="st-guardian"><Input id="st-guardian" value={form.guardianName} onChange={e => set('guardianName')(e.target.value)} maxLength={120} />{error('guardianName')}</Field>
          <Field label="HP wali" htmlFor="st-phone" hint="Untuk kirim kuitansi lewat WhatsApp."><Input id="st-phone" inputMode="tel" value={form.guardianPhone} onChange={e => set('guardianPhone')(e.target.value)} aria-invalid={!!errors.guardianPhone} />{error('guardianPhone')}</Field>
        </div>
      </div>
    </FormSheet>
  )
}
