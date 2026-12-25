/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Clock, FileText, Paperclip, Plus, Undo2, X, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { dayOf, shortDate } from '@/features/attendance/app/format'
import { fileToJpegDataUrl } from '@/features/attendance/app/image'
import type { TodayStatus } from '@/features/attendance/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { ATTACHMENT } from '@/features/files/contract'
import { daysInclusive, LEAVE_LIMITS, LEAVE_STATUS_LABEL, LEAVE_TYPES, leaveTypeLabel, type LeaveList, type LeaveRequest, type LeaveStatus } from '@/features/leave/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'

const STATUS_STYLE: Record<LeaveStatus, { icon: LucideIcon; className: string }> = {
  pending: { icon: Clock, className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300' },
  approved: { icon: Check, className: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300' },
  rejected: { icon: X, className: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' },
}

export function StatusBadge({ status }: { status: LeaveStatus }) {
  const { icon: Icon, className } = STATUS_STYLE[status]
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${className}`}><Icon className="size-3" />{LEAVE_STATUS_LABEL[status]}</span>
}

export const period = (start: string, end: string) => start === end ? shortDate.format(dayOf(start)) : `${shortDate.format(dayOf(start))} – ${shortDate.format(dayOf(end))}`

function LeaveDialog({ today, onClose, onDone }: { today: string; onClose: () => void; onDone: () => void }) {
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(today)
  const days = start && end && end >= start ? daysInclusive(start, end) : 0
  return <FormDialog title="Ajukan izin" description="Admin akan meninjau pengajuan Anda. Selama belum diputuskan, pengajuan bisa ditarik kembali."
    submit="Kirim pengajuan" busyLabel="Mengirim…" onClose={onClose}
    onSubmit={async (data) => {
      const file = data.get('attachment')
      let attachment: string | null = null
      if (file instanceof File && file.size > 0) {
        attachment = await fileToJpegDataUrl(file, ATTACHMENT)
        if (!attachment) throw new Error('Lampiran harus berupa foto atau scan yang bisa dibaca, dan tidak terlalu besar. PDF belum didukung.')
      }
      await request('/api/leave', 'POST', { type: data.get('type'), start_date: start, end_date: end, reason: data.get('reason'), attachment })
      toast.success('Pengajuan izin terkirim.')
      onDone()
    }}>
    <div className="space-y-2">
      <Label htmlFor="leave-type">Jenis izin</Label>
      <Select name="type" defaultValue="sick">
        <SelectTrigger id="leave-type" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{LEAVE_TYPES.map((type) => <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <div className="grid grid-cols-2 gap-4">
      <div className="space-y-2"><Label htmlFor="leave-start">Tanggal mulai</Label><Input id="leave-start" type="date" required value={start} onChange={(e) => { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value) }} /></div>
      <div className="space-y-2"><Label htmlFor="leave-end">Tanggal selesai</Label><Input id="leave-end" type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} /></div>
      {days > 0 && <p className={`col-span-2 -mt-2 text-sm ${days > LEAVE_LIMITS.maxDays ? 'text-destructive' : 'text-muted-foreground'}`} aria-live="polite">{days} hari kalender, termasuk hari Minggu dan libur.{days > LEAVE_LIMITS.maxDays ? ` Paling lama ${LEAVE_LIMITS.maxDays} hari per pengajuan.` : ''}</p>}
    </div>
    <div className="space-y-2">
      <Label htmlFor="leave-reason">Alasan</Label>
      <Textarea id="leave-reason" name="reason" rows={3} required maxLength={LEAVE_LIMITS.reason} />
    </div>
    <div className="space-y-2">
      <Label htmlFor="leave-file">Lampiran (opsional)</Label>
      <Input id="leave-file" name="attachment" type="file" accept="image/*" aria-describedby="leave-file-help" />
      <p id="leave-file-help" className="text-xs text-muted-foreground">Foto atau scan, misalnya surat dokter. Gambar diperkecil otomatis. PDF belum didukung.</p>
    </div>
  </FormDialog>
}

export default function Leave() {
  const { data, error } = useQuery<LeaveList>({ queryKey: ['/api/leave?size=100'] })
  const { data: status } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const [open, setOpen] = useState(false)
  const [withdrawing, setWithdrawing] = useState<LeaveRequest | null>(null)

  async function withdraw(leave: LeaveRequest) {
    try { await request(`/api/leave/${leave.id}`, 'DELETE'); toast.success('Pengajuan izin ditarik.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menarik pengajuan.') }
  }

  return <div className="space-y-6 pt-3">
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Pengajuan izin</h1>
      <Button onClick={() => setOpen(true)} disabled={!status?.employee}><Plus />Ajukan</Button>
    </div>
    {status && !status.employee && <Alert role="status"><AlertDescription>Akun Anda belum terdaftar sebagai karyawan, jadi belum bisa mengajukan izin.</AlertDescription></Alert>}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="space-y-4">{[0, 1].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>}
    {data && data.items.length === 0 && <div className="rounded-lg bg-card p-8 text-center text-muted-foreground shadow-sm"><FileText className="mx-auto mb-2 size-8" />Belum ada pengajuan izin.</div>}
    {data && data.items.length > 0 && <ul className="space-y-4" aria-label="Riwayat pengajuan izin">
      {data.items.map((leave: LeaveRequest) => <li key={leave.id} className="rounded-2xl bg-card p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div><p className="font-bold">{leaveTypeLabel(leave.type)}</p><p className="text-sm text-muted-foreground">{period(leave.start_date, leave.end_date)}</p></div>
          <StatusBadge status={leave.status} />
        </div>
        <p className="mt-3 text-sm break-words">{leave.reason}</p>
        {leave.has_attachment && <a href={`/api/leave/${leave.id}/attachment`} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><Paperclip className="size-4" />Lihat lampiran</a>}
        {leave.status === 'pending' && <div className="mt-3 flex justify-end"><Button variant="outline" size="sm" onClick={() => setWithdrawing(leave)}><Undo2 />Tarik pengajuan</Button></div>}
      </li>)}
    </ul>}
    {open && status && <LeaveDialog today={status.date} onClose={() => setOpen(false)} onDone={() => setOpen(false)} />}
    <AlertDialog open={withdrawing !== null} onOpenChange={(next) => { if (!next) setWithdrawing(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Tarik pengajuan ini?</AlertDialogTitle>
          <AlertDialogDescription>{withdrawing && `${leaveTypeLabel(withdrawing.type)}, ${period(withdrawing.start_date, withdrawing.end_date)}. `}Pengajuan dan lampirannya dihapus. Anda bisa mengajukan lagi kapan saja.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (withdrawing) void withdraw(withdrawing) }}>Tarik pengajuan</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
