/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { levelOf, rupiah, type Student, type StudentChange } from '../contract'
import { Field } from './fields'
import { GRADE_OPTIONS, notify } from './labels'

type Props = { student?: Student; branchId: number | null; defaultFee: number; onClose: () => void }

/** Registration (no `student`) and edit of a student. */
export function StudentForm({ student, branchId, defaultFee, onClose }: Props) {
  const initial = {
    name: student?.name ?? '', birthPlace: student?.birthPlace ?? '', birthDate: student?.birthDate ?? '', address: student?.address ?? '',
    parentName: student?.parentName ?? '', parentPhone: student?.parentPhone ?? '', grade: student ? String(student.grade) : '',
  }
  const [form, setForm] = useState(initial)
  const [fee, setFee] = useState<number | null>(defaultFee)
  const [discount, setDiscount] = useState<number | null>(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = (key: keyof typeof initial) => (value: string) => setForm(current => ({ ...current, [key]: value }))
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || (!student && (fee !== defaultFee || discount !== 0))
  const payable = Math.max(0, (fee ?? 0) - (discount ?? 0))

  async function submit() {
    setBusy(true); setErrors({})
    try {
      const body = { ...form, grade: form.grade === '' ? null : Number(form.grade), ...(student ? {} : { fee: fee ?? 0, discount: discount ?? 0 }) }
      const result = student
        ? await request<StudentChange>(`/api/bimbel/students/${student.id}`, 'PUT', body)
        : await request<StudentChange>(`/api/bimbel/students${branchId ? `?cabang=${branchId}` : ''}`, 'POST', body)
      toast.success(student ? 'Data siswa disimpan.' : `${result.student.name} didaftarkan.`)
      notify(result.notices, toast)
      onClose()
    } catch (error) {
      if (error instanceof RequestError && error.status === 400) setErrors((error.data as { errors?: Record<string, string> }).errors ?? {})
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  const error = (key: string) => errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>
  return (
    <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={student ? `Ubah ${student.name}` : 'Siswa baru'}
      description={student ? 'Mengganti kelas memeriksa ulang jenjang guru siswa ini.' : 'Biaya pendaftaran dicatat di kas cabang, dan tagihan bulan ini dibuat bila tarif sudah diatur.'}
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
        {!student && (
          <div className="grid gap-3 rounded-lg border bg-muted/40 p-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Biaya pendaftaran" htmlFor="st-fee"><NumberInput id="st-fee" prefix="Rp" value={fee} onChange={setFee} min={0} /></Field>
              <Field label="Diskon" htmlFor="st-discount"><NumberInput id="st-discount" prefix="Rp" value={discount} onChange={setDiscount} min={0} max={fee ?? 0} />{error('discount')}</Field>
            </div>
            <p className="text-sm">Dibayar sekarang: <strong>{rupiah(payable)}</strong>{payable === 0 && <span className="text-muted-foreground"> (tidak dicatat di kas)</span>}</p>
          </div>
        )}
      </div>
    </FormSheet>
  )
}
