/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Pencil, UserCheck } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { ATTENDANCE_LABEL, type AttendanceStatus, type MonthRow, type TodayRow, type TodaySummary, type WeekSummary } from '../contract'
import { NeedBranch, branchParam, useBranch } from './branch'
import { Field } from './fields'
import { Kiosks } from './Kiosks'
import { useDefaults } from './me'

function ManualDialog({ row, date, branchId, onClose }: { row: { teacherId: number; name: string; status?: string; checkIn?: string | null; checkOut?: string | null; note?: string }; date: string; branchId: number; onClose: () => void }) {
  const [status, setStatus] = useState<AttendanceStatus>(row.status && row.status !== 'belum' ? row.status as AttendanceStatus : 'hadir')
  const fix = (value?: string | null) => value ? value.replace('.', ':') : ''
  return (
    <FormDialog title={`Absensi ${row.name}`} description="Catat atau koreksi kehadiran secara manual. Perubahan ini dicatat di log audit."
      submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async (data) => {
        await request(`/api/bimbel/attendance/${row.teacherId}${branchParam(branchId)}`, 'PUT', { date: data.get('date'), status, checkIn: status === 'hadir' ? data.get('checkIn') : null, checkOut: status === 'hadir' ? data.get('checkOut') : null, note: data.get('note') })
        toast.success('Absensi disimpan.'); onClose()
      }}>
      <Field label="Tanggal" htmlFor="at-date"><Input id="at-date" name="date" type="date" required defaultValue={date} /></Field>
      <Field label="Status" htmlFor="at-status">
        <Select value={status} onValueChange={(value) => setStatus(value as AttendanceStatus)}><SelectTrigger id="at-status" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(ATTENDANCE_LABEL) as AttendanceStatus[]).map(key => <SelectItem key={key} value={key}>{ATTENDANCE_LABEL[key]}</SelectItem>)}</SelectContent></Select>
      </Field>
      {status === 'hadir' && <div className="grid grid-cols-2 gap-3"><Field label="Datang" htmlFor="at-in"><Input id="at-in" name="checkIn" type="time" required defaultValue={fix(row.checkIn)} /></Field><Field label="Pulang" htmlFor="at-out"><Input id="at-out" name="checkOut" type="time" defaultValue={fix(row.checkOut)} /></Field></div>}
      <Field label="Catatan" htmlFor="at-note"><Input id="at-note" name="note" maxLength={300} defaultValue={row.note} /></Field>
    </FormDialog>
  )
}

const STATUS_TEXT = (row: TodayRow) => row.status === 'belum' ? 'Belum datang' : row.status === 'hadir' ? (row.checkOut ? 'Sudah pulang' : row.teachingNow ? 'Mengajar' : 'Hadir') : ATTENDANCE_LABEL[row.status]

function Today({ branchId }: { branchId: number }) {
  const query = useQuery<TodaySummary>({ queryKey: [`/api/bimbel/attendance/today${branchParam(branchId)}`], refetchInterval: 30_000 })
  const [editing, setEditing] = useState<TodayRow | null>(null)
  if (!query.data) return <Skeleton className="h-60 w-full" />
  const { counts, rows, date } = query.data
  const tiles: [string, number][] = [['Dijadwalkan', counts.scheduled], ['Sudah datang', counts.arrived], ['Sudah pulang', counts.left], ['Sedang mengajar', counts.teachingNow], ['Izin / sakit / alpa', counts.izin + counts.sakit + counts.alpa], ['Belum datang', counts.notYet]]
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{tiles.map(([label, value]) => <div key={label} className="rounded-lg border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="text-2xl font-semibold tabular-nums">{value}</div></div>)}</div>
      {rows.length === 0 ? <EmptyState icon={UserCheck} title="Belum ada guru di cabang ini" /> : (
        <div className="overflow-x-auto rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead>Guru</TableHead><TableHead>Status</TableHead><TableHead>Datang</TableHead><TableHead>Pulang</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
          <TableBody>{rows.map(row => (
            <TableRow key={row.teacherId}>
              <TableCell className="font-medium">{row.name}{!row.scheduled && <span className="ml-2 text-xs font-normal text-muted-foreground">tidak dijadwalkan</span>}</TableCell>
              <TableCell><Badge variant={row.status === 'hadir' ? 'default' : row.status === 'belum' ? 'outline' : 'secondary'}>{STATUS_TEXT(row)}</Badge>{row.note && <span className="ml-2 text-xs text-muted-foreground">{row.note}</span>}</TableCell>
              <TableCell className="tabular-nums">{row.checkIn ?? '–'}</TableCell><TableCell className="tabular-nums">{row.checkOut ?? '–'}</TableCell>
              <TableCell><Button variant="ghost" size="icon" aria-label={`Catat absensi ${row.name}`} onClick={() => setEditing(row)}><Pencil /></Button></TableCell>
            </TableRow>
          ))}</TableBody></Table></div>
      )}
      {editing && <ManualDialog row={editing} date={date} branchId={branchId} onClose={() => setEditing(null)} />}
    </div>
  )
}

function Recap({ branchId }: { branchId: number }) {
  const defaults = useDefaults()
  const [month, setMonth] = useState('')
  const week = useQuery<WeekSummary>({ queryKey: [`/api/bimbel/attendance/week${branchParam(branchId)}`] })
  const monthly = useQuery<{ month: string; rows: MonthRow[] }>({ queryKey: [`/api/bimbel/attendance/month${branchParam(branchId)}&bulan=${month || defaults?.today.slice(0, 7) || ''}`], enabled: !!defaults })
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">7 hari terakhir</h2>
        {!week.data ? <Skeleton className="h-32 w-full" /> : (
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead className="text-right">Hadir</TableHead><TableHead className="text-right">Izin</TableHead><TableHead className="text-right">Sakit</TableHead><TableHead className="text-right">Alpa</TableHead></TableRow></TableHeader>
            <TableBody>{week.data.days.map(day => <TableRow key={day.date}><TableCell>{new Date(`${day.date}T00:00:00Z`).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</TableCell><TableCell className="text-right tabular-nums">{day.hadir}</TableCell><TableCell className="text-right tabular-nums">{day.izin}</TableCell><TableCell className="text-right tabular-nums">{day.sakit}</TableCell><TableCell className="text-right tabular-nums">{day.alpa}</TableCell></TableRow>)}</TableBody></Table></div>
        )}
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold">Rekap bulanan</h2><Input type="month" className="w-44" aria-label="Bulan" value={month || monthly.data?.month || ''} onChange={e => setMonth(e.target.value)} /></div>
        {!monthly.data ? <Skeleton className="h-32 w-full" /> : (
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Guru</TableHead><TableHead className="text-right">Hadir</TableHead><TableHead className="text-right">Izin</TableHead><TableHead className="text-right">Sakit</TableHead><TableHead className="text-right">Alpa</TableHead><TableHead className="text-right">Rata-rata jam</TableHead></TableRow></TableHeader>
            <TableBody>{monthly.data.rows.map(row => <TableRow key={row.teacherId}><TableCell className="font-medium">{row.name}</TableCell><TableCell className="text-right tabular-nums">{row.hadir}</TableCell><TableCell className="text-right tabular-nums">{row.izin}</TableCell><TableCell className="text-right tabular-nums">{row.sakit}</TableCell><TableCell className="text-right tabular-nums">{row.alpa}</TableCell><TableCell className="text-right tabular-nums">{row.averageHours ?? '–'}</TableCell></TableRow>)}</TableBody></Table></div>
        )}
      </section>
    </div>
  )
}

/** Presensi guru for admins: today, the recap, and the kiosk devices. */
export default function Attendance() {
  const { me, branchId } = useBranch()
  const [params, setParams] = useSearchParams()
  if (!me) return <Skeleton className="h-40 w-full" />
  const tab = params.get('tab') ?? 'hari-ini'
  return (
    <div className="space-y-6">
      <PageHeader title="Presensi guru" description="Kehadiran guru lewat QR di layar cabang, dan koreksi oleh admin." />
      <Tabs value={tab} onValueChange={(value) => { const next = new URLSearchParams(params); next.set('tab', value); setParams(next) }}>
        <TabsList className="max-w-full justify-start overflow-x-auto"><TabsTrigger value="hari-ini">Hari ini</TabsTrigger><TabsTrigger value="rekap">Rekap</TabsTrigger><TabsTrigger value="kiosk">Perangkat kiosk</TabsTrigger></TabsList>
      </Tabs>
      {tab === 'kiosk' ? <Kiosks /> : branchId === null ? <NeedBranch /> : tab === 'rekap' ? <Recap branchId={branchId} /> : <Today branchId={branchId} />}
    </div>
  )
}
