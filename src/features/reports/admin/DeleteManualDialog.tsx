/** @jsxImportSource react */
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { dayOf, longDate } from '@/features/attendance/app/format'
import { CORRECTION_NOTE_MAX } from '@/features/reports/contract'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'

export type DeleteTarget = { id: number; name: string; date: string }

/** Deletes a row an admin had added. The reason is kept in the list of deleted rows under the report. */
export function DeleteManualDialog({ target, onClose, onDone }: { target: DeleteTarget; onClose: () => void; onDone: (message: string) => void }) {
  return <FormDialog title={`Hapus absensi ${target.name}?`} destructive
    description={`Absensi manual ${longDate.format(dayOf(target.date))} dihapus dari laporan dan rekap. Alasan dan waktunya tetap tercatat.`}
    submit="Hapus absensi" busyLabel="Menghapus…" onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/reports/${target.id}`, 'DELETE', { note: data.get('note') })
      onDone('Absensi manual dihapus.')
    }}>
    <div className="space-y-2">
      <Label htmlFor="delete-note">Alasan penghapusan</Label>
      <Textarea id="delete-note" name="note" rows={2} required maxLength={CORRECTION_NOTE_MAX} placeholder="Contoh: salah pilih karyawan" />
    </div>
  </FormDialog>
}
