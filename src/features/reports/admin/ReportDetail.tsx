/** @jsxImportSource react */
import { formatMinutes } from '@/features/attendance/hours'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink, MapPin, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { clock, dayOf, duration, longDate } from '@/features/attendance/app/format'
import type { ListPage } from '@/features/list/contract'
import type { Employee } from '@/features/employees/contract'
import { FACE_MATCH_THRESHOLD } from '@/features/face/contract'
import { PUNCH_LABELS, outsideLabel } from '@/features/review/contract'
import type { ReportDetail as Detail } from '@/features/reports/contract'
import { useSettings } from '@/features/attendance/admin/useSettings'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { date } from '@/ui/shared'
import { CorrectionDialog } from './CorrectionDialog'
import { DeleteManualDialog } from './DeleteManualDialog'

const stamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
const map = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`

function Punch({ title, id, kind, at, lat, lng, distance, radius, photo, face, timeZone, late }: {
  title: string; id: number; kind: 'in' | 'out'; at: string | null; lat: number | null; lng: number | null; distance: number | null; radius: number | null; photo: boolean; face: number | null; timeZone: string; late?: boolean
}) {
  return <Card>
    <CardHeader>
      <CardDescription>{title}</CardDescription>
      <CardTitle className="flex items-center gap-2 text-2xl tabular-nums">{at ? clock(timeZone).format(new Date(at)) : '–'}{late && <Badge variant="destructive">Terlambat</Badge>}</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3 text-sm">
      {lat !== null && lng !== null
        ? <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><MapPin className="size-4 text-muted-foreground" />
            <a href={map(lat, lng)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">{lat.toFixed(5)}, {lng.toFixed(5)}<ExternalLink className="size-3" /></a>
            {distance !== null && <span className="text-muted-foreground">{distance} m dari titik{radius !== null ? ` (radius ${radius} m)` : ''}</span>}</p>
        : <p className="text-muted-foreground">{at ? 'Tanpa titik lokasi (dicatat manual).' : 'Belum ada.'}</p>}
      {at && <p className="text-muted-foreground">{face !== null ? `Wajah cocok (jarak ${face.toFixed(2)}, batas ${FACE_MATCH_THRESHOLD}).` : 'Verifikasi wajah tidak dilakukan.'}</p>}
      {photo
        ? <a href={`/api/attendance/${id}/${kind}`} target="_blank" rel="noreferrer"><img src={`/api/attendance/${id}/${kind}`} alt={`Selfie ${title.toLowerCase()}`} className="max-h-64 rounded-lg border object-cover" /></a>
        : at && <p className="text-muted-foreground">Tanpa foto selfie.</p>}
    </CardContent>
  </Card>
}

export default function ReportDetail() {
  const { id } = useParams()
  const { data, error } = useQuery<Detail>({ queryKey: [`/api/admin/reports/${id}`] })
  const settings = useSettings()
  const employees = useQuery<ListPage<Employee>>({ queryKey: ['/api/admin/employees?size=100'] })
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const navigate = useNavigate()
  const timeZone = settings?.timezone ?? 'Asia/Jakarta'

  if (error) return <div className="space-y-4"><Button variant="ghost" asChild><Link to="/admin/reports"><ArrowLeft />Kembali ke laporan</Link></Button><Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert></div>
  if (!data) return <Skeleton className="h-96" />

  const reportFor = (kind: 'start' | 'end') => data.reports.find((r) => r.kind === kind)
  return <div className="space-y-6">
    <Button variant="ghost" size="sm" asChild className="-ml-3"><Link to="/admin/reports"><ArrowLeft />Kembali ke laporan</Link></Button>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">{data.employee.name}{data.corrected_at && <Badge variant="secondary">Dikoreksi</Badge>}</h1>
        <p className="text-sm text-muted-foreground">@{data.employee.username}{data.employee.position ? ` · ${data.employee.position}` : ''} · {longDate.format(dayOf(data.date))}</p>
        <p className="text-sm text-muted-foreground">{data.shift ? `Shift ${data.shift.name} (${data.shift.start_time}–${data.shift.end_time}), saat ini` : 'Belum ada shift'}{data.check_out_at ? ` · durasi ${duration(data.check_in_at, data.check_out_at)}` : ' · belum pulang'}</p>
        <p className="text-sm text-muted-foreground">Telat {formatMinutes(data.late_min)} · Pulang cepat {formatMinutes(data.early_min)} · Lembur {formatMinutes(data.overtime_min)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {data.manual && <Button variant="outline" onClick={() => setDeleting(true)}><Trash2 />Hapus</Button>}
        <Button onClick={() => setEditing(true)} disabled={!settings || !employees.data}><Pencil />Koreksi waktu</Button>
      </div>
    </div>

    <div className="grid gap-4 md:grid-cols-2">
      <Punch title="Masuk" id={data.id} kind="in" at={data.check_in_at} lat={data.check_in_lat} lng={data.check_in_lng} distance={data.check_in_distance_m} radius={data.location?.radius_m ?? null} photo={data.check_in_photo} face={data.check_in_face} timeZone={timeZone} late={data.late} />
      <Punch title="Pulang" id={data.id} kind="out" at={data.check_out_at} lat={data.check_out_lat} lng={data.check_out_lng} distance={data.check_out_distance_m} radius={data.location?.radius_m ?? null} photo={data.check_out_photo} face={data.check_out_face} timeZone={timeZone} />
    </div>

    {data.approvals.length > 0 && <section className="space-y-3" aria-labelledby="approvals">
      <h2 id="approvals" className="text-lg font-semibold">Absen di luar area yang disetujui</h2>
      <ul className="space-y-3">{data.approvals.map((item) => <li key={item.id} className="rounded-xl border bg-card p-4 text-sm">
        <p className="font-medium">{PUNCH_LABELS[item.kind]}{item.reason ? `: ${outsideLabel(item.reason)}` : ', dikirim bersama check-in'}</p>
        {item.note && <p className="mt-1 break-words italic">“{item.note}”</p>}
        <p className="mt-1 text-xs text-muted-foreground">Disetujui {item.decided_by ?? 'admin yang sudah dihapus'}, {date.format(new Date(item.decided_at))}</p>
      </li>)}</ul>
    </section>}

    <section className="space-y-3" aria-labelledby="work-reports">
      <h2 id="work-reports" className="text-lg font-semibold">Laporan kerja</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {(['start', 'end'] as const).map((kind) => { const r = reportFor(kind); return <Card key={kind}>
          <CardHeader><CardDescription>{kind === 'start' ? 'Laporan awal' : 'Laporan akhir'}</CardDescription></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {r ? <>
              <a href={`/api/attendance/${data.id}/report-${kind}`} target="_blank" rel="noreferrer"><img src={`/api/attendance/${data.id}/report-${kind}`} alt={`Foto laporan ${kind === 'start' ? 'awal' : 'akhir'}`} className="max-h-64 rounded-lg border object-cover" /></a>
              <p className="break-words italic">{r.note ? `“${r.note}”` : 'Tidak ada keterangan.'}</p>
              <p className="text-xs text-muted-foreground">Dikirim {stamp.format(new Date(r.created_at))}</p>
            </> : <p className="text-muted-foreground">Tidak dikirim (laporan bersifat opsional).</p>}
          </CardContent>
        </Card> })}
      </div>
    </section>

    <section className="space-y-3" aria-labelledby="audit">
      <h2 id="audit" className="text-lg font-semibold">Riwayat koreksi</h2>
      {data.audit.length === 0 ? <p className="text-sm text-muted-foreground">Belum pernah dikoreksi.</p>
        : <ol className="space-y-3">{data.audit.map((entry) => <li key={entry.id} className="rounded-xl border bg-card p-4 text-sm">
            <p className="font-medium">{entry.admin ?? 'Admin dihapus'} <span className="font-normal text-muted-foreground">· {date.format(new Date(entry.created_at))} {clock(timeZone).format(new Date(entry.created_at))}</span></p>
            <p className="mt-1 break-words">{entry.note}</p>
            <p className="mt-2 text-xs text-muted-foreground tabular-nums">
              {entry.before_in === entry.after_in && entry.before_out === entry.after_out ? 'Waktu masuk dan pulang tidak berubah.' : <>{entry.before_in === null ? 'Dibuat manual' : `Sebelumnya ${clock(timeZone).format(new Date(entry.before_in))} – ${entry.before_out ? clock(timeZone).format(new Date(entry.before_out)) : 'belum pulang'}`}
              {' → '}Sekarang {clock(timeZone).format(new Date(entry.after_in))} – {entry.after_out ? clock(timeZone).format(new Date(entry.after_out)) : 'belum pulang'}</>}
            </p>
          </li>)}</ol>}
    </section>

    {deleting && <DeleteManualDialog target={{ id: data.id, name: data.employee.name, date: data.date }} onClose={() => setDeleting(false)} onDone={(message) => { toast.success(message); navigate('/admin/reports', { replace: true }) }} />}
    {editing && settings && employees.data && <CorrectionDialog target={{ id: data.id, name: data.employee.name, check_in_at: data.check_in_at, check_out_at: data.check_out_at }} employees={employees.data.items} timezone={settings.timezone}
      onClose={() => setEditing(false)} onDone={(message) => { toast.success(message); setEditing(false) }} />}
  </div>
}
