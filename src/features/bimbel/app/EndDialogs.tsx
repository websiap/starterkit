/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { stopNotices, type Enrollment, type StopResult, type Student, type StudentChange } from '../contract'
import { BalanceLeft } from './Balance'
import { Field } from './fields'
import { notify } from './labels'
import { useDefaults } from './me'
import { useDebtChoice } from './Packages'

function Waive({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={(value) => onChange(value === true)} />
      <span>Hapus sisa cicilan<span className="block text-xs text-muted-foreground">Bila tidak dicentang, cicilan tetap terbit sesuai jadwal dan tetap harus dibayar.</span></span></label>
  )
}

/** Instalments of this enrollment that can still be waived. */
export const canWaive = (enrollment: Enrollment) => enrollment.fees.some(fee => fee.planType === 'installment' && !fee.waived)

/** `Akhiri`: a student stops or finishes one program. On one that already ended, only its instalments are left to waive. */
export function StopDialog({ enrollment, onClose }: { enrollment: Enrollment; onClose: () => void }) {
  const today = useDefaults()?.today ?? ''
  const ended = enrollment.status !== 'aktif'
  const [status, setStatus] = useState<'berhenti' | 'selesai'>('berhenti')
  const [endOn, setEndOn] = useState('')
  const [waive, setWaive] = useState(ended)
  const debt = useDebtChoice(enrollment.id, !ended && (enrollment.pack?.debt ?? 0) > 0, true)
  return (
    <FormDialog title={ended ? 'Hapus sisa cicilan' : `Akhiri ${enrollment.programName}`} submit={ended ? 'Hapus sisa cicilan' : 'Akhiri program'} busyLabel="Menyimpan…" canSubmit={!debt.loading} destructive onClose={onClose}
      description={ended ? `Cicilan ${enrollment.programName} yang belum terbit tidak akan terbit, dan yang belum dibayar dibatalkan.` : 'Biaya berkala tidak ditagih lagi. Tagihan untuk periode sebelumnya tetap harus dibayar.'}
      onSubmit={async (data) => {
        const result = await request<StopResult>(`/api/bimbel/enrollments/${enrollment.id}/stop`, 'POST', { status, endOn: endOn || today, waive, debt: debt.input(data) })
        toast.success(ended ? 'Sisa cicilan dihapus.' : 'Program diakhiri.')
        notify(stopNotices(result), toast)
        onClose()
      }}>
      {!ended && <>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sebagai" htmlFor="stop-status">
            <Select value={status} onValueChange={(value) => setStatus(value as 'berhenti' | 'selesai')}>
              <SelectTrigger id="stop-status" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="berhenti">Berhenti</SelectItem><SelectItem value="selesai">Selesai</SelectItem></SelectContent>
            </Select>
          </Field>
          <Field label="Hari terakhir" htmlFor="stop-end"><Input id="stop-end" type="date" value={endOn || today} max={today} onChange={e => setEndOn(e.target.value)} required /></Field>
        </div>
        {canWaive(enrollment) && <Waive checked={waive} onChange={setWaive} />}
        {debt.form}
      </>}
    </FormDialog>
  )
}

/** `Siswa keluar`: every program ends, the teacher and the lessons go. */
export function ExitDialog({ student, onClose }: { student: Student; onClose: () => void }) {
  const [waive, setWaive] = useState(false)
  return (
    <FormDialog title={`Tandai ${student.name} keluar?`} description="Guru dilepas, sesinya dihapus, dan semua programnya berakhir hari ini. Tagihan dan kwitansinya tetap tersimpan." submit="Tandai keluar" busyLabel="Menyimpan…" destructive onClose={onClose}
      onSubmit={async () => {
        const result = await request<StudentChange>(`/api/bimbel/students/${student.id}/status`, 'POST', { status: 'keluar', waive })
        toast.success(`${student.name} ditandai keluar.`)
        notify(result.notices, toast)
        onClose()
      }}>
      <BalanceLeft studentId={student.id} />
      <Waive checked={waive} onChange={setWaive} />
    </FormDialog>
  )
}
