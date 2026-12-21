/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArchiveRestore, HardDriveUpload, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { KIND_LABELS, PHASE_LABELS, RESTORE_PHASE_LABELS, SCOPE_LABELS, type Backup, type BackupSchedule, type Restore, type ScheduleKind, type SiteBackups } from '@/features/sitebackup/contract'
import { WEEKDAYS } from '@/features/sites/contract'
import { ago, formatBytes, formatDateTime, formatInZone, selectClass } from '@/features/sites/app/format'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { RestoreDialog } from './RestoreDialog'

// SPEC section 12: the site page's Backup tab. Backups go straight from the site to the admin's bucket; this tab
// starts them, shows their progress and history, sets the site's schedule, and restores one (RestoreDialog).

const STATUS: Record<Backup['status'], { label: string; variant: 'success' | 'destructive' | 'warning' }> = {
  running: { label: 'Berjalan', variant: 'warning' },
  done: { label: 'Berhasil', variant: 'success' },
  failed: { label: 'Gagal', variant: 'destructive' },
}

export function BackupTab({ siteId, connected }: { siteId: number; connected: boolean }) {
  const queryClient = useQueryClient()
  const key = [`/api/sites/${siteId}/backups`]
  const { data, error } = useQuery<SiteBackups>({
    queryKey: key,
    // Every 3 s while a backup or restore runs, as the other progress pages do.
    refetchInterval: query => query.state.data?.backups.some(b => b.status === 'running') || query.state.data?.restores.some(activeRestore) ? 3000 : false,
  })
  const [starting, setStarting] = useState(false)
  const [removing, setRemoving] = useState<Backup | null>(null)
  const [restoring, setRestoring] = useState<Backup | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })

  async function start() {
    setStarting(true)
    try {
      await request(`/api/sites/${siteId}/backups`, 'POST')
      toast.success('Backup dimulai. Situs mengunggah langsung ke penyimpanan; ini bisa beberapa menit.')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Backup tidak bisa dimulai.')
    } finally {
      setStarting(false)
      void refresh()
    }
  }

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat backup…</p>
  const running = data.backups.find(b => b.status === 'running')
  const lastDone = data.backups.find(b => b.status === 'done')
  const restore = data.restores[0]
  const busy = !!running || data.restores.some(activeRestore)
  return <div className="grid gap-4 lg:grid-cols-2">
    {!data.supported && <Alert className="lg:col-span-2" role="status"><AlertDescription>
      Connector situs ini belum bisa membuat backup. Perbarui connector ke 0.4.0 atau lebih baru dari halaman Pembaruan.
    </AlertDescription></Alert>}
    <Card className="min-w-0">
      <CardHeader><CardTitle>Backup</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {running
          ? <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-2"><Badge variant="warning">Berjalan</Badge><span>{PHASE_LABELS[running.step] ?? running.step}</span></p>
            <p className="text-muted-foreground">{running.files ? `${running.files} file, ${formatBytes(running.bytes)}. ` : ''}Dimulai {ago(running.started_at)}.</p>
          </div>
          : lastDone
            ? <p>Terakhir berhasil {ago(lastDone.finished_at)}: {lastDone.files} file, {formatBytes(lastDone.bytes)} dan database {formatBytes(lastDone.db_bytes)}.</p>
            : <p className="text-muted-foreground">Belum ada backup yang berhasil.</p>}
        {restore && <RestoreStatus restore={restore} />}
        <p className="text-muted-foreground">Situs ini memakai {formatBytes(data.usedBytes)} penyimpanan. {data.keep} backup terakhir disimpan; file yang sama disimpan sekali.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void start()} disabled={starting || busy || !data.supported || !connected}><HardDriveUpload />{starting ? 'Memulai…' : 'Backup sekarang'}</Button>
          <Button variant="outline" asChild><Link to="/app/site-backups">Penyimpanan</Link></Button>
        </div>
      </CardContent>
    </Card>
    <ScheduleCard key={JSON.stringify(data.schedule)} siteId={siteId} schedule={data.schedule} onSaved={refresh} />
    <Card className="min-w-0 lg:col-span-2">
      <CardHeader><CardTitle>Riwayat</CardTitle></CardHeader>
      <CardContent>
        {data.backups.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada backup.</p>
          : <Table>
            <TableHeader><TableRow>
              <TableHead>Waktu</TableHead><TableHead>Status</TableHead><TableHead className="hidden sm:table-cell">Jenis</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Ukuran</TableHead><TableHead className="hidden text-right md:table-cell">Baru diunggah</TableHead><TableHead className="w-20"><span className="sr-only">Aksi</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>{data.backups.map(backup => <TableRow key={backup.id}>
              <TableCell className="whitespace-nowrap">
                {formatDateTime(backup.started_at)}
                {backup.status === 'done' && <span className="block text-xs text-muted-foreground tabular-nums sm:hidden">{formatBytes(backup.bytes + backup.db_bytes)}</span>}
              </TableCell>
              <TableCell className="whitespace-normal">
                <Badge variant={STATUS[backup.status].variant}>{STATUS[backup.status].label}</Badge>
                {backup.error && <p className="mt-1 max-w-md break-words text-xs text-destructive">{backup.error}</p>}
              </TableCell>
              <TableCell className="hidden sm:table-cell">{KIND_LABELS[backup.kind]}</TableCell>
              <TableCell className="hidden text-right whitespace-nowrap tabular-nums sm:table-cell">{backup.status === 'done' ? formatBytes(backup.bytes + backup.db_bytes) : '-'}</TableCell>
              <TableCell className="hidden text-right whitespace-nowrap tabular-nums md:table-cell">{backup.status === 'done' ? formatBytes(backup.new_bytes) : '-'}</TableCell>
              <TableCell className="whitespace-nowrap text-right">
                {backup.status === 'done' && data.url && <Button variant="ghost" size="icon" aria-label={`Pulihkan backup ${formatDateTime(backup.started_at)}`} title="Pulihkan"
                  disabled={busy || !data.supported || !connected} onClick={() => setRestoring(backup)}><ArchiveRestore /></Button>}
                {backup.status !== 'running' && <Button variant="ghost" size="icon" aria-label={`Hapus backup ${formatDateTime(backup.started_at)}`} title="Hapus" onClick={() => setRemoving(backup)}><Trash2 /></Button>}
              </TableCell>
            </TableRow>)}</TableBody>
          </Table>}
      </CardContent>
    </Card>
    {restoring && data.url && <RestoreDialog siteId={siteId} url={data.url} backup={restoring} onClose={() => setRestoring(null)} onStarted={() => void refresh()} />}
    <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus backup ${removing ? formatDateTime(removing.started_at) : ''}?`}
      description="Backup ini tidak bisa dipulihkan lagi. File yang masih dipakai backup lain tetap disimpan."
      onConfirm={async () => {
        if (!removing) return
        await request(`/api/backups/${removing.id}`, 'DELETE')
        toast.success('Backup dihapus.')
        void refresh()
      }} />
  </div>
}

const activeRestore = (restore: Restore) => restore.status === 'waiting' || restore.status === 'running'

/** The latest restore: its progress, or how it ended. */
function RestoreStatus({ restore }: { restore: Restore }) {
  const what = `${SCOPE_LABELS[restore.scope].toLowerCase()} dari backup ${formatDateTime(restore.backup_at)}`
  if (activeRestore(restore)) return <div className="space-y-1">
    <p className="flex flex-wrap items-center gap-2"><Badge variant="warning">Memulihkan</Badge><span>{RESTORE_PHASE_LABELS[restore.step] ?? restore.step}</span></p>
    <p className="text-muted-foreground">Pemulihan {what}, dimulai {ago(restore.started_at)}.</p>
  </div>
  return <div className="space-y-1">
    <p className="flex flex-wrap items-center gap-2">
      <Badge variant={restore.status === 'done' ? 'success' : 'destructive'}>{restore.status === 'done' ? 'Pemulihan berhasil' : 'Pemulihan gagal'}</Badge>
      <span className="text-muted-foreground">{ago(restore.finished_at)}</span>
    </p>
    <p className="text-muted-foreground">{restore.status === 'done' ? `Situs dipulihkan: ${what}.` : `Pemulihan ${what}.`}</p>
    {restore.error && <p className="break-words text-xs text-destructive">{restore.error}</p>}
  </div>
}

function ScheduleCard({ siteId, schedule, onSaved }: { siteId: number; schedule: BackupSchedule; onSaved: () => void }) {
  const [kind, setKind] = useState<ScheduleKind>(schedule.schedule)
  const [weekday, setWeekday] = useState(schedule.weekday ?? 0)
  const [hour, setHour] = useState(schedule.hour ?? 2)
  const [saving, setSaving] = useState(false)
  const zone = schedule.time_zone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  const changed = kind !== schedule.schedule || (kind !== 'off' && (hour !== schedule.hour || (kind === 'weekly' && weekday !== schedule.weekday)))

  async function save() {
    setSaving(true)
    try {
      await request(`/api/sites/${siteId}/backup-schedule`, 'PUT', { schedule: kind, weekday, hour, time_zone: zone })
      toast.success(kind === 'off' ? 'Backup terjadwal dimatikan.' : 'Jadwal backup disimpan.')
      onSaved()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Jadwal tidak tersimpan.')
    } finally {
      setSaving(false)
    }
  }

  return <Card className="min-w-0">
    <CardHeader><CardTitle>Jadwal</CardTitle></CardHeader>
    <CardContent className="space-y-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="backup-kind">Backup otomatis</Label>
          <select id="backup-kind" className={selectClass} value={kind} onChange={e => setKind(e.target.value as ScheduleKind)}>
            <option value="off">Mati</option><option value="daily">Harian</option><option value="weekly">Mingguan</option>
          </select>
        </div>
        {kind === 'weekly' && <div className="space-y-1">
          <Label htmlFor="backup-day">Hari</Label>
          <select id="backup-day" className={selectClass} value={weekday} onChange={e => setWeekday(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 0].map(day => <option key={day} value={day}>{WEEKDAYS[day]}</option>)}
          </select>
        </div>}
        {kind !== 'off' && <div className="space-y-1">
          <Label htmlFor="backup-hour">Jam</Label>
          <select id="backup-hour" className={selectClass} value={hour} onChange={e => setHour(Number(e.target.value))}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
        </div>}
        <Button variant="outline" onClick={() => void save()} disabled={saving || !changed}>{saving ? 'Menyimpan…' : 'Simpan jadwal'}</Button>
      </div>
      <p className="text-muted-foreground">
        {schedule.schedule !== 'off' && schedule.next_at ? `Berikutnya ${formatInZone(schedule.next_at, zone)} (${zone}).` : `Zona waktu ${zone}.`}
        {' '}Pilih jam situs sepi pengunjung.
      </p>
    </CardContent>
  </Card>
}
