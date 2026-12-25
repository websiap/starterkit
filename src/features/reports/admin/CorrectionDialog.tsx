/** @jsxImportSource react */
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import type { Employee } from '@/features/employees/contract'
import { CORRECTION_NOTE_MAX } from '@/features/reports/contract'
import { utcToLocalInput, type Timezone } from '@/features/common/time'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'

/** The row being corrected, or null to add a row for a day the employee has none. */
export type CorrectionTarget = { id: number; name: string; check_in_at: string; check_out_at: string | null } | null

/** Fills in the form from what an employee reported (features/review). Times are wall-clock, as the inputs hold them. */
type Suggestion = { user_id: number; name: string; check_in?: string; check_out?: string; note: string }

/**
 * Corrects the times of a row, or adds one. Times are wall-clock in the app timezone and nothing else changes: a correction
 * has no GPS fix and no selfie, and the old and new times and the reason are kept in the audit trail.
 */
export function CorrectionDialog({ target, employees, timezone, suggest, onClose, onDone }: {
  target: CorrectionTarget; employees: Employee[]; timezone: Timezone; suggest?: Suggestion; onClose: () => void; onDone: (message: string) => void
}) {
  return <FormDialog title={target ? `Koreksi absensi ${target.name}` : suggest ? `Tambah absensi ${suggest.name}` : 'Tambah absensi manual'}
    description={target ? 'Ubah waktu masuk atau pulang. Hapus waktu pulang untuk membuka kembali absensinya.' : 'Untuk hari yang tidak punya absensi sama sekali, misalnya karyawan lupa check-in.'}
    submit="Simpan koreksi" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      const body = { check_in: data.get('check_in'), check_out: data.get('check_out') || null, note: data.get('note') }
      if (target) await request(`/api/admin/reports/${target.id}`, 'PUT', body)
      else await request('/api/admin/reports', 'POST', { ...body, user_id: suggest?.user_id ?? Number(data.get('user_id')) })
      onDone(target ? 'Koreksi disimpan.' : 'Absensi manual ditambahkan.')
    }}>
    {!target && !suggest && <div className="space-y-2">
      <Label htmlFor="correction-employee">Karyawan</Label>
      <Select name="user_id" required>
        <SelectTrigger id="correction-employee" className="w-full"><SelectValue placeholder="Pilih karyawan" /></SelectTrigger>
        <SelectContent>{employees.map((employee) => <SelectItem key={employee.user_id} value={String(employee.user_id)}>{employee.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>}
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="correction-in">Waktu masuk</Label><Input id="correction-in" name="check_in" type="datetime-local" required defaultValue={suggest?.check_in ?? (target ? utcToLocalInput(target.check_in_at, timezone) : '')} /></div>
      <div className="space-y-2"><Label htmlFor="correction-out">Waktu pulang</Label><Input id="correction-out" name="check_out" type="datetime-local" defaultValue={suggest?.check_out ?? (target?.check_out_at ? utcToLocalInput(target.check_out_at, timezone) : '')} /></div>
    </div>
    <div className="space-y-2">
      <Label htmlFor="correction-note">Alasan koreksi</Label>
      <Textarea id="correction-note" name="note" rows={2} required defaultValue={suggest?.note} maxLength={CORRECTION_NOTE_MAX} aria-describedby="correction-help" />
      <p id="correction-help" className="text-xs text-muted-foreground">Wajib diisi dan tercatat bersama waktu lama dan baru. Waktu memakai zona waktu aplikasi dan tidak boleh di masa depan; selisih masuk dan pulang paling lama 24 jam. Status terlambat dihitung ulang.</p>
    </div>
  </FormDialog>
}
