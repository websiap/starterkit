/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { PROBLEMS, PROBLEM_LIMITS, REVIEW_NOTE_MAX, type Problem } from '@/features/review/contract'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { deviceName } from './device'

/** What the app already knows when the employee opens the report: the error it showed, and how often it was tried. */
export type ProblemStart = { problem?: Problem; at?: string; message?: string; tries?: { count: number; first: string; last: string } | null }

/** "Lapor ke admin": a punch that did not work or was forgotten. `now` is the current wall-clock time in the app timezone. */
export function ProblemDialog({ start, now, onClose }: { start: ProblemStart; now: string; onClose: () => void }) {
  const [problem, setProblem] = useState<Problem | ''>(start.problem ?? '')
  const forgot = problem === 'forgot-in' || problem === 'forgot-out'
  return <FormDialog title="Lapor ke admin" description="Laporan ini bukan absen. Admin memeriksanya, lalu mencatat atau mengoreksi absen Anda."
    submit="Kirim laporan" busyLabel="Mengirim…" canSubmit={problem !== ''} onClose={onClose}
    onSubmit={async (data) => {
      await request('/api/problems', 'POST', {
        problem, at: data.get('at') || null, note: data.get('note'), device: deviceName(navigator.userAgent),
        ...(problem === start.problem ? { message: (start.message ?? '').slice(0, PROBLEM_LIMITS.message), attempts: start.tries?.count ?? 1, first_at: start.tries?.first ?? null, last_at: start.tries?.last ?? null } : {}),
      })
      toast.success('Laporan dikirim ke admin.')
      onClose()
    }}>
    <div className="grid max-h-[55vh] gap-4 overflow-y-auto px-1">
      <div className="space-y-2">
        <Label htmlFor="problem">Masalah</Label>
        <Select value={problem} onValueChange={(value) => setProblem(value as Problem)}>
          <SelectTrigger id="problem" className="w-full"><SelectValue placeholder="Pilih masalah" /></SelectTrigger>
          <SelectContent>{PROBLEMS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {forgot && <div className="space-y-2">
        <Label htmlFor="problem-at">{problem === 'forgot-in' ? 'Anda datang pukul' : 'Anda pulang pukul'}</Label>
        <Input key={problem} id="problem-at" name="at" type="datetime-local" required max={now} defaultValue={start.at} />
      </div>}
      <div className="space-y-2">
        <Label htmlFor="problem-note">Keterangan{problem === 'other' ? '' : ' (opsional)'}</Label>
        <Textarea id="problem-note" name="note" rows={3} maxLength={REVIEW_NOTE_MAX} required={problem === 'other'} />
      </div>
      <p className="text-xs text-muted-foreground">Jenis HP dan peramban Anda, serta jumlah dan waktu percobaan, ikut dikirim supaya admin bisa menilai masalahnya.</p>
    </div>
  </FormDialog>
}
