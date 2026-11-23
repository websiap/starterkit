/** @jsxImportSource react */
// The job operator screen (PLAN phase 5 item 1): the alarm core's queue as an administrator sees it — what is
// pending, what is leased, and the review of `unknown` and `failed` work. Re-running an `unknown` job may repeat
// an effect that already happened, so the dialog says so and asks for an explicit acknowledgment first.
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pause, Play, RefreshCw, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import type { JobOpsView, JobRow } from '@/features/donations/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const KEY = ['/api/admin/pekerjaan']

const TABS = [
  { key: 'open', label: 'Antrean' },
  { key: 'unknown', label: 'Belum pasti' },
  { key: 'failed', label: 'Gagal' },
  { key: 'settled', label: 'Selesai' },
] as const

const EFFECT_BADGE = { internal: 'secondary', destructive: 'warning', external: 'default' } as const
const EFFECT_LABEL = { internal: 'Internal', destructive: 'Menghapus data', external: 'Layanan luar' } as const
/** What each job does, in words; an unlisted kind shows its code. */
const KIND_LABEL: Record<string, string> = {
  'tracking.conversion': 'Kirim konversi iklan',
  'followup.scan': 'Pindai tindak lanjut harian',
  'schedule.scan': 'Jalankan jadwal pesan',
  'asset.cleanup': 'Bersihkan berkas tak terpakai',
  'unique-allocation.release': 'Lepas kode unik',
}
const STATE_BADGE: Record<JobRow['state'], { label: string; variant: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'destructive' }> = {
  pending: { label: 'Menunggu', variant: 'secondary' },
  leased: { label: 'Berjalan', variant: 'default' },
  succeeded: { label: 'Selesai', variant: 'success' },
  failed: { label: 'Gagal', variant: 'destructive' },
  unknown: { label: 'Belum pasti', variant: 'warning' },
  cancelled: { label: 'Dibatalkan', variant: 'outline' },
}

/** The confirm dialog for re-running an `unknown` job: the PLAN's duplicate-risk warning, made explicit. */
function RetryDialog({ job, onClose }: { job: JobRow; onClose: () => void }) {
  const client = useQueryClient()
  const [ack, setAck] = useState(false)
  const [busy, setBusy] = useState(false)
  const retry = async () => {
    setBusy(true)
    try {
      await request(`/api/admin/pekerjaan/${job.id}`, 'POST', { action: 'retry', ack: true })
      toast.success('Pekerjaan dijalankan ulang.')
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal.') } finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Jalankan ulang pekerjaan yang belum pasti?</DialogTitle>
        <DialogDescription>
          Pekerjaan <span className="font-medium">{KIND_LABEL[job.kind] ?? job.kind}</span> ({job.dedupeKey}) berhenti tanpa hasil tercatat —
          dampaknya mungkin sudah terjadi. Menjalankannya lagi bisa mengulang efek itu (pesan ganda, permintaan ganda
          ke penyedia). Lanjutkan hanya bila Anda yakin efeknya belum terjadi, atau pengulangannya tidak berbahaya.
        </DialogDescription>
      </DialogHeader>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={ack} onCheckedChange={checked => setAck(checked === true)} />
        <span>Saya paham risiko duplikat ini dan tetap ingin menjalankan ulang.</span>
      </label>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
        <Button type="button" disabled={!ack || busy} onClick={() => void retry()}><RefreshCw />Jalankan ulang</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

export default function Pekerjaan() {
  const client = useQueryClient()
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('open')
  const [retrying, setRetrying] = useState<JobRow | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, error, isLoading } = useQuery<JobOpsView>({
    queryKey: [...KEY, tab],
    queryFn: () => request<JobOpsView>(`/api/admin/pekerjaan?state=${tab}`, 'GET'),
  })
  const jobs = data?.jobs ?? []
  const act = async (run: () => Promise<unknown>, message: string) => {
    setBusy(true)
    try { await run(); toast.success(message); void client.invalidateQueries({ queryKey: KEY }) }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal.') } finally { setBusy(false) }
  }
  const description = useMemo(() => ({
    open: 'Pekerjaan yang masih menunggu atau sedang berjalan.',
    unknown: 'Berhenti tanpa hasil tercatat: dampaknya mungkin sudah terjadi. Tinjau sebelum menjalankan ulang.',
    failed: 'Gagal set seluruh percobaan. Menjalankan ulang aman: efeknya belum terjadi.',
    settled: 'Riwayat pekerjaan yang selesai atau dibatalkan.',
  }), [])
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Antrean kerja</h1>
        <p className="text-sm text-muted-foreground">{description[tab]}</p>
      </div>
      <Button type="button" variant={data?.paused ? 'default' : 'outline'}
        disabled={busy || !data}
        onClick={() => void act(() => request('/api/admin/pekerjaan/dispatch', 'PUT', { paused: !data?.paused }),
          data?.paused ? 'Pengiriman pekerjaan dilanjutkan.' : 'Pengiriman pekerjaan dijeda; hanya pekerjaan internal yang berjalan.')}>
        {data?.paused ? <Play /> : <Pause />}{data?.paused ? 'Lanjutkan pengiriman' : 'Jeda pengiriman'}
      </Button>
    </div>
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Status pekerjaan">
      {TABS.map(entry => <Button key={entry.key} type="button" role="tab" aria-selected={tab === entry.key}
        variant={tab === entry.key ? 'default' : 'outline'} size="sm"
        onClick={() => setTab(entry.key)}>
        {entry.label}{data && entry.key !== 'open' ? ` (${data.counts[entry.key as 'unknown' | 'failed'] ?? 0})` : ''}
      </Button>)}
    </div>
    {error && <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>}
    {isLoading && <Skeleton className="h-40 w-full" />}
    {!isLoading && !error && <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader><TableRow>
          <TableHead className="pl-3">Pekerjaan</TableHead><TableHead>Status</TableHead><TableHead>Percobaan</TableHead>
          <TableHead>Jadwal</TableHead><TableHead>Keterangan</TableHead><TableHead className="text-right">Aksi</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {jobs.map(job => <TableRow key={job.id}>
            <TableCell className="pl-3">
              <div className="font-medium">{KIND_LABEL[job.kind] ?? job.kind}</div>
              <div className="max-w-72 truncate text-xs text-muted-foreground">{job.dedupeKey}</div>
            </TableCell>
            <TableCell className="space-x-1 whitespace-nowrap">
              <Badge variant={STATE_BADGE[job.state].variant}>{STATE_BADGE[job.state].label}</Badge>
              <Badge variant={EFFECT_BADGE[job.effect]}>{EFFECT_LABEL[job.effect]}</Badge>
            </TableCell>
            <TableCell className="tabular-nums whitespace-nowrap">{job.attempts}/{job.maxAttempts}</TableCell>
            <TableCell className="text-muted-foreground whitespace-nowrap">
              {job.state === 'leased' && job.leaseUntil ? `berjalan s.d. ${when.format(job.leaseUntil)}` : when.format(job.dueAt)}
            </TableCell>
            <TableCell className="max-w-80 text-xs text-muted-foreground">{job.lastError ?? ''}</TableCell>
            <TableCell className="text-right whitespace-nowrap">
              {job.state === 'pending' && <Button type="button" variant="ghost" size="sm" disabled={busy}
                onClick={() => void act(() => request(`/api/admin/pekerjaan/${job.id}`, 'DELETE'), 'Pekerjaan dibatalkan.')}>
                <XCircle />Batalkan</Button>}
              {job.state === 'failed' && <Button type="button" variant="ghost" size="sm" disabled={busy}
                onClick={() => void act(() => request(`/api/admin/pekerjaan/${job.id}`, 'POST', { action: 'retry' }), 'Pekerjaan dijalankan ulang.')}>
                <RefreshCw />Jalankan ulang</Button>}
              {job.state === 'unknown' && <Button type="button" variant="ghost" size="sm" onClick={() => setRetrying(job)}>
                <RefreshCw />Tinjau</Button>}
            </TableCell>
          </TableRow>)}
          {!jobs.length && <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
            {tab === 'unknown' ? 'Tidak ada pekerjaan yang belum pasti.' : tab === 'failed' ? 'Tidak ada pekerjaan gagal.' : 'Tidak ada pekerjaan.'}
          </TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>}
    {retrying && <RetryDialog job={retrying} onClose={() => setRetrying(null)} />}
  </div>
}
