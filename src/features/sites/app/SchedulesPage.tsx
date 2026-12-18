/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { scheduleClock, type Schedule } from '@/features/sites/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request, type Workspace } from '@/ui/shared'
import { ago, formatInZone } from './format'
import { inputOf, ScheduleDialog } from './ScheduleDialog'

// SPEC section 10: scheduled updates, weekly, for one site or the sites of a tag. Stored data only: the page contacts no
// site, and a run is the Pembaruan page's work done by the dashboard (its batch is linked from the row).

export default function SchedulesPage() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { data, error } = useQuery<Schedule[]>({ queryKey: ['/api/schedules'], enabled: admin })
  // 'new': the dialog for a new schedule; a schedule: the dialog to change it.
  const [editing, setEditing] = useState<Schedule | 'new' | null>(null)
  const [removing, setRemoving] = useState<Schedule | null>(null)

  async function toggle(schedule: Schedule) {
    try {
      await request(`/api/schedules/${schedule.id}`, 'PUT', { ...inputOf(schedule), enabled: !schedule.enabled })
      toast.success(schedule.enabled ? `${schedule.name} dijeda.` : `${schedule.name} dilanjutkan.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    }
  }
  const menu = (schedule: Schedule) => <RowActions label={`Aksi untuk ${schedule.name}`}
    actions={[
      { label: 'Ubah', icon: Pencil, onSelect: () => setEditing(schedule) },
      schedule.enabled ? { label: 'Jeda', icon: Pause, onSelect: () => toggle(schedule) } : { label: 'Lanjutkan', icon: Play, onSelect: () => toggle(schedule) },
    ]}
    danger={[{ label: 'Hapus jadwal', icon: Trash2, onSelect: () => setRemoving(schedule) }]} />

  const add = <Button onClick={() => setEditing('new')}><Plus />Tambah jadwal</Button>
  return <div className="space-y-6">
    <PageHeader title="Jadwal" actions={admin && !!data?.length && add}
      description="Pembaruan mingguan otomatis untuk satu situs atau semua situs dengan satu tag. Hasilnya dikirim sebagai peringatan." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {admin && !data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat jadwal…</p>}
    {!admin && <EmptyState icon={CalendarClock} title="Belum ada jadwal" description="Hanya admin yang mengelola jadwal pembaruan." />}
    {data?.length === 0 && <EmptyState icon={CalendarClock} title="Belum ada jadwal"
      description="Atur hari dan jam, dan Jagawp memperbarui plugin, tema, dan WordPress minor tanpa dijalankan satu per satu." action={add} />}

    {!!data?.length && <>
      <div className="hidden rounded-xl border bg-card md:block">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Jadwal</TableHead><TableHead>Waktu</TableHead><TableHead>Memperbarui</TableHead><TableHead>Berikutnya</TableHead><TableHead>Terakhir</TableHead>
            <TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{data.map(schedule => <TableRow key={schedule.id}>
            <TableCell className="max-w-72">
              <span className="flex items-center gap-2"><span className="truncate font-medium" title={schedule.name}>{schedule.name}</span><Paused schedule={schedule} /></span>
              <span className="block truncate text-xs text-muted-foreground"><Target schedule={schedule} /></span>
            </TableCell>
            <TableCell>{scheduleClock(schedule)}<span className="block text-xs text-muted-foreground">{schedule.time_zone}</span></TableCell>
            <TableCell>{what(schedule)}</TableCell>
            <TableCell>{next(schedule)}</TableCell>
            <TableCell className="max-w-72 whitespace-normal"><Last schedule={schedule} /></TableCell>
            <TableCell>{menu(schedule)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>
      <div className="space-y-2 md:hidden">{data.map(schedule => <div key={schedule.id} className="space-y-2 rounded-xl border bg-card p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <span className="flex flex-wrap items-center gap-2"><span className="font-medium break-words">{schedule.name}</span><Paused schedule={schedule} /></span>
            <span className="block text-xs break-words text-muted-foreground"><Target schedule={schedule} /></span>
          </div>
          {menu(schedule)}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Waktu</dt><dd>{scheduleClock(schedule)} <span className="text-muted-foreground">({schedule.time_zone})</span></dd>
          <dt className="text-muted-foreground">Memperbarui</dt><dd>{what(schedule)}</dd>
          <dt className="text-muted-foreground">Berikutnya</dt><dd>{next(schedule)}</dd>
          <dt className="text-muted-foreground">Terakhir</dt><dd><Last schedule={schedule} /></dd>
        </dl>
      </div>)}</div>
    </>}

    {editing && <ScheduleDialog schedule={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)}
      onDone={(message) => { setEditing(null); toast.success(message) }} />}
    <ConfirmDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus jadwal ${removing?.name ?? ''}?`}
      description="Pembaruan yang sudah masuk antrean tetap berjalan. Catatan di Aktivitas tetap disimpan."
      onConfirm={async () => {
        if (!removing) return
        await request(`/api/schedules/${removing.id}`, 'DELETE')
        toast.success(`${removing.name} dihapus.`)
      }} />
  </div>
}

const Paused = ({ schedule }: { schedule: Schedule }) => schedule.enabled ? null : <Badge variant="outline">Dijeda</Badge>

/** The site it updates, or the tag and how many sites carry it now. */
function Target({ schedule }: { schedule: Schedule }) {
  if (schedule.site !== null) return <>Situs <Link to={`/app/situs/${schedule.site}`} className="hover:text-primary hover:underline">{schedule.site_name}</Link></>
  return <>Tag {schedule.tag} · {schedule.sites ? `${schedule.sites} situs` : 'belum ada situs dengan tag ini'}</>
}

const what = (schedule: Schedule) => [schedule.plugins && 'Plugin', schedule.themes && 'Tema', schedule.core && 'WordPress minor'].filter(Boolean).join(', ')

/** The next run, on the clock of the schedule's own time zone, the one its weekday and hour are in. */
const next = (schedule: Schedule) => schedule.enabled ? formatInZone(schedule.next_at, schedule.time_zone) : <span className="text-muted-foreground">-</span>

/** When it last ran, how that went, and the batch it made. */
function Last({ schedule }: { schedule: Schedule }) {
  if (!schedule.last_run_at) return <span className="text-muted-foreground">Belum pernah</span>
  return <>
    {ago(schedule.last_run_at)}
    <span className="block text-xs text-muted-foreground">
      {schedule.last_note}{schedule.last_batch && <> · <Link to={`/app/pembaruan/${schedule.last_batch}`} className="text-primary underline underline-offset-4">Lihat</Link></>}
    </span>
  </>
}
