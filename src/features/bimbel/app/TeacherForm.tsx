/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { RequestError, request } from '@/ui/shared'
import { LEVELS, type Level, type Teacher } from '../contract'
import { Field } from './fields'
import { useMe } from './me'

/** Create (no `teacher`) and edit a teacher. Only the central admin picks the branches; a branch admin's teachers teach at their branch. */
export function TeacherForm({ teacher, onClose }: { teacher?: Teacher; onClose: () => void }) {
  const { me } = useMe()
  const pusat = me?.role === 'pusat'
  const initial = {
    name: teacher?.name ?? '', phone: teacher?.phone ?? '', employeeNo: teacher?.employeeNo ?? '', birthDate: teacher?.birthDate ?? '', address: teacher?.address ?? '',
    levels: teacher?.levels ?? ([] as Level[]), branchIds: teacher?.branches.map(branch => branch.id) ?? ([] as number[]),
  }
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const toggle = <T,>(list: T[], item: T) => list.includes(item) ? list.filter(x => x !== item) : [...list, item]

  async function submit() {
    setBusy(true); setErrors({})
    try {
      if (teacher) await request(`/api/bimbel/teachers/${teacher.id}`, 'PUT', form)
      else await request('/api/bimbel/teachers', 'POST', form)
      toast.success(teacher ? 'Data guru disimpan.' : 'Guru ditambahkan.')
      onClose()
    } catch (error) {
      if (error instanceof RequestError && error.status === 400) setErrors((error.data as { errors?: Record<string, string> }).errors ?? {})
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }
  const error = (key: string) => errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>

  return (
    <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={teacher ? `Ubah ${teacher.name}` : 'Guru baru'}
      description="Jenjang yang diajar menentukan siswa mana yang bisa ditugaskan ke guru ini." dirty={dirty} busy={busy} onSubmit={submit} submitLabel={teacher ? 'Simpan' : 'Tambah guru'}>
      <div className="grid gap-4">
        <Field label="Nama" htmlFor="tc-name"><Input id="tc-name" value={form.name} maxLength={100} required onChange={e => setForm({ ...form, name: e.target.value })} aria-invalid={!!errors.name} />{error('name')}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nomor induk" htmlFor="tc-no" hint="Dipakai sebagai username akun."><Input id="tc-no" value={form.employeeNo} maxLength={40} onChange={e => setForm({ ...form, employeeNo: e.target.value })} />{error('employeeNo')}</Field>
          <Field label="HP" htmlFor="tc-phone"><Input id="tc-phone" inputMode="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />{error('phone')}</Field>
        </div>
        <Field label="Tanggal lahir" htmlFor="tc-birth"><Input id="tc-birth" type="date" value={form.birthDate} onChange={e => setForm({ ...form, birthDate: e.target.value })} />{error('birthDate')}</Field>
        <Field label="Alamat" htmlFor="tc-address"><Textarea id="tc-address" rows={2} maxLength={300} value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Jenjang yang diajar</legend>
          <div className="flex flex-wrap gap-4">
            {LEVELS.map(level => (
              <label key={level} className="flex items-center gap-2 text-sm"><Checkbox checked={form.levels.includes(level)} onCheckedChange={() => setForm({ ...form, levels: toggle(form.levels, level) })} />{level === 'SMA' ? 'SMA/SMK' : level}</label>
            ))}
          </div>
          {error('levels')}
        </fieldset>
        {pusat && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Mengajar di cabang</legend>
            <div className="flex flex-wrap gap-4">
              {me!.branches.filter(branch => branch.active || form.branchIds.includes(branch.id)).map(branch => (
                <label key={branch.id} className="flex items-center gap-2 text-sm"><Checkbox checked={form.branchIds.includes(branch.id)} onCheckedChange={() => setForm({ ...form, branchIds: toggle(form.branchIds, branch.id) })} />{branch.name}</label>
              ))}
            </div>
            {error('branchIds')}
          </fieldset>
        )}
      </div>
    </FormSheet>
  )
}
