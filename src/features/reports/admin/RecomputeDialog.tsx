/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { dayOf, shortDate } from '@/features/attendance/app/format'
import { formatMinutes } from '@/features/attendance/hours'
import type { Outcome, RecomputePreview } from '@/features/reports/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'

const SHOWN = 50
const PARTS = [['late_min', 'Telat'], ['early_min', 'Pulang cepat'], ['overtime_min', 'Lembur']] as const

/** Only what differs: `Telat 1j → –`. */
function differences(before: Outcome, after: Outcome): string[] {
  const parts = PARTS.filter(([key]) => before[key] !== after[key]).map(([key, label]) => `${label} ${formatMinutes(before[key])} → ${formatMinutes(after[key])}`)
  if (before.late !== after.late) parts.push(after.late ? 'Menjadi terlambat' : 'Tidak lagi terlambat')
  return parts
}

/** Shows which rows of the period no longer fit the holidays and work days, and stores the new minutes when the admin agrees. */
export function RecomputeDialog({ month, title, onClose, onDone }: { month: string; title: string; onClose: () => void; onDone: (message: string) => void }) {
  // Always asked anew: an old answer would show changes that are no longer the ones to be stored.
  const { data, error, isFetching } = useQuery<RecomputePreview>({ queryKey: [`/api/admin/reports/recompute?month=${month}`], staleTime: 0, gcTime: 0 })
  const changes = data?.changes ?? []
  return <FormDialog title={`Hitung ulang ${title}`}
    description="Telat, pulang cepat, dan lembur dihitung ulang memakai hari libur dan hari kerja shift yang berlaku sekarang. Jam masuk dan pulang tidak berubah."
    submit={changes.length ? `Simpan ${changes.length} perubahan` : 'Simpan'} busyLabel="Menyimpan…" canSubmit={changes.length > 0 && !isFetching} onClose={onClose}
    onSubmit={async () => {
      const { changed } = await request<{ changed: number }>('/api/admin/reports/recompute', 'POST', { month })
      onDone(`${changed} absensi dihitung ulang.`)
    }}>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-32" />}
    {data && changes.length === 0 && <p className="rounded-lg border p-4 text-sm text-muted-foreground">Tidak ada yang berubah. Semua absensi periode ini sudah sesuai.</p>}
    {changes.length > 0 && <>
      <ul className="max-h-[45vh] divide-y overflow-y-auto rounded-lg border">
        {changes.slice(0, SHOWN).map((change) => <li key={change.id} className="space-y-0.5 px-3 py-2 text-sm">
          <p className="flex justify-between gap-3"><span className="font-medium">{change.name}</span><span className="whitespace-nowrap text-muted-foreground">{shortDate.format(dayOf(change.date))}</span></p>
          <p className="text-xs text-muted-foreground tabular-nums">{differences(change.before, change.after).join(' · ')}</p>
        </li>)}
      </ul>
      {changes.length > SHOWN && <p className="text-xs text-muted-foreground">Dan {changes.length - SHOWN} absensi lainnya.</p>}
      <p className="text-xs text-muted-foreground">Nilai lama tercatat di riwayat koreksi setiap absensi.</p>
    </>}
  </FormDialog>
}
