/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { clock, dayOf, shortDate } from '@/features/attendance/app/format'
import { utcToLocalInput, type Timezone } from '@/features/common/time'
import type { AdminOvertime, OvertimeDetail } from '@/features/overtime/contract'
import { CORRECTION_NOTE_MAX } from '@/features/reports/contract'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'

/** Fills in the end an employee forgot, or changes the times of a session. Times are wall-clock in the app timezone. */
export function OvertimeCorrectionDialog({ session, timezone, onClose, onDone }: { session: AdminOvertime; timezone: Timezone; onClose: () => void; onDone: (message: string) => void }) {
  const { data } = useQuery<OvertimeDetail>({ queryKey: [`/api/admin/overtime/${session.id}`], enabled: session.corrected })
  const at = (iso: string | null) => iso ? clock(timezone).format(new Date(iso)) : 'belum selesai'
  return <FormDialog title={`Koreksi lembur ${session.name}`} description={`Lembur insidental ${shortDate.format(dayOf(session.date))}. Foto dan lokasi dari karyawan tidak berubah.`}
    submit="Simpan koreksi" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async (data) => {
      await request(`/api/admin/overtime/${session.id}`, 'PUT', { start: data.get('start'), end: data.get('end') || null, note: data.get('note') })
      onDone('Koreksi lembur disimpan.')
    }}>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="overtime-start">Waktu mulai</Label><Input id="overtime-start" name="start" type="datetime-local" required defaultValue={session.start_at ? utcToLocalInput(session.start_at, timezone) : ''} /></div>
      <div className="space-y-2"><Label htmlFor="overtime-end">Waktu selesai</Label><Input id="overtime-end" name="end" type="datetime-local" required={session.end_at !== null} defaultValue={session.end_at ? utcToLocalInput(session.end_at, timezone) : ''} /></div>
    </div>
    <div className="space-y-2">
      <Label htmlFor="overtime-note">Alasan koreksi</Label>
      <Textarea id="overtime-note" name="note" rows={2} required maxLength={CORRECTION_NOTE_MAX} placeholder="Contoh: lupa menekan Selesai Lembur, dikonfirmasi atasan" aria-describedby="overtime-note-help" />
      <p id="overtime-note-help" className="text-xs text-muted-foreground">Wajib diisi dan tercatat bersama waktu lama dan baru. Lama lembur paling banyak 24 jam.</p>
    </div>
    {data && data.audit.length > 0 && <div className="space-y-2 text-xs text-muted-foreground">
      <p className="font-medium text-foreground">Riwayat koreksi</p>
      <ul className="max-h-40 space-y-2 overflow-y-auto">{data.audit.map((entry) => <li key={entry.id}>
        <p className="break-words">{entry.admin ?? 'Admin dihapus'}, {shortDate.format(new Date(entry.created_at))}: {entry.note}</p>
        <p className="tabular-nums">{at(entry.before_start)} – {at(entry.before_end)} → {at(entry.after_start)} – {at(entry.after_end)}</p>
      </li>)}</ul>
    </div>}
  </FormDialog>
}
