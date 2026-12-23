/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { RequestError, request } from '@/ui/shared'
import { levelOf, type ReceiptSummary, type Registered, type Student, type StudentChange } from '../contract'
import { branchParam } from './branch'
import { EnrollFields, issuedText, useDiscounts, useEnrollment, useOpenPrograms } from './EnrollFields'
import { Field } from './fields'
import { GRADE_OPTIONS, notify } from './labels'
import { PaidDialog } from './receipts'

type Props = { student?: Student; branchId: number | null; onClose: () => void }

/** Registration (no `student`) and edit of a student. */
export function StudentForm({ student, branchId, onClose }: Props) {
  const initial = {
    name: student?.name ?? '', birthPlace: student?.birthPlace ?? '', birthDate: student?.birthDate ?? '', address: student?.address ?? '',
    parentName: student?.parentName ?? '', parentPhone: student?.parentPhone ?? '', grade: student ? String(student.grade) : '',
  }
  const [form, setForm] = useState(initial)
  const programs = useOpenPrograms(student ? null : branchId)
  const enrollment = useEnrollment(programs, useDiscounts(student ? null : branchId))
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = (key: keyof typeof initial) => (value: string) => setForm(current => ({ ...current, [key]: value }))
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || (!student && enrollment.dirty)

  async function submit() {
    setBusy(true); setErrors({})
    try {
      const body = { ...form, grade: form.grade === '' ? null : Number(form.grade) }
      if (student) {
        const result = await request<StudentChange>(`/api/bimbel/students/${student.id}`, 'PUT', body)
        toast.success('Data siswa disimpan.')
        notify(result.notices, toast)
        return onClose()
      }
      const result = await request<Registered>(`/api/bimbel/students${branchParam(branchId)}`, 'POST', { ...body, ...enrollment.body })
      toast.success(`${result.student.name} didaftarkan.${enrollment.program ? issuedText(result) : ' Belum ikut program.'}`)
      notify(result.notices, toast)
      if (result.receipt) setReceipt(result.receipt); else onClose()
    } catch (error) {
      if (error instanceof RequestError && error.status === 400) setErrors((error.data as { errors?: Record<string, string> }).errors ?? {})
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  if (receipt) return <PaidDialog payment={receipt} onClose={onClose} />
  const error = (key: string) => errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>
  return (
    <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={student ? `Ubah ${student.name}` : 'Siswa baru'}
      description={student ? 'Mengganti kelas memeriksa ulang jenjang guru siswa ini. Harga programnya tidak berubah.' : 'Data siswa, programnya, dan tagihan pertamanya disimpan sekaligus.'}
      dirty={dirty} busy={busy} onSubmit={submit} submitLabel={student ? 'Simpan' : 'Daftarkan'}>
      <div className="grid gap-4">
        <Field label="Nama siswa" htmlFor="st-name"><Input id="st-name" value={form.name} onChange={e => set('name')(e.target.value)} maxLength={100} required aria-invalid={!!errors.name} />{error('name')}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tempat lahir" htmlFor="st-place"><Input id="st-place" value={form.birthPlace} onChange={e => set('birthPlace')(e.target.value)} maxLength={100} /></Field>
          <Field label="Tanggal lahir" htmlFor="st-birth"><Input id="st-birth" type="date" value={form.birthDate} onChange={e => set('birthDate')(e.target.value)} required aria-invalid={!!errors.birthDate} />{error('birthDate')}</Field>
        </div>
        <Field label="Kelas" htmlFor="st-grade" hint={form.grade === '' ? undefined : `Jenjang ${levelOf(Number(form.grade))}`}>
          <Select value={form.grade} onValueChange={set('grade')}>
            <SelectTrigger id="st-grade" className="w-full" aria-invalid={!!errors.grade}><SelectValue placeholder="Pilih kelas" /></SelectTrigger>
            <SelectContent>{GRADE_OPTIONS.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
          {error('grade')}
        </Field>
        <Field label="Alamat" htmlFor="st-address"><Textarea id="st-address" value={form.address} onChange={e => set('address')(e.target.value)} maxLength={300} rows={2} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nama orang tua" htmlFor="st-parent"><Input id="st-parent" value={form.parentName} onChange={e => set('parentName')(e.target.value)} maxLength={100} required aria-invalid={!!errors.parentName} />{error('parentName')}</Field>
          <Field label="HP orang tua" htmlFor="st-phone" hint="Dipakai untuk kirim kwitansi lewat WhatsApp."><Input id="st-phone" inputMode="tel" value={form.parentPhone} onChange={e => set('parentPhone')(e.target.value)} required aria-invalid={!!errors.parentPhone} />{error('parentPhone')}</Field>
        </div>
        {!student && <EnrollFields form={enrollment} programs={programs} grade={form.grade === '' ? null : Number(form.grade)} optional errors={errors} />}
      </div>
    </FormSheet>
  )
}
