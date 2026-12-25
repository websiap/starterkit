/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ExternalLink, MapPin, Pencil, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { useSettings } from '@/features/attendance/admin/useSettings'
import { dayOf, shortDate, weekdayClock } from '@/features/attendance/app/format'
import { utcToLocalInput, type Timezone } from '@/features/common/time'
import { OvertimeCorrectionDialog } from '@/features/overtime/admin/OvertimeCorrectionDialog'
import type { AdminOvertime } from '@/features/overtime/contract'
import { CorrectionDialog } from '@/features/reports/admin/CorrectionDialog'
import { PUNCH_LABELS, REVIEW_NOTE_MAX, outsideLabel, problemLabel, type ReviewList, type ReviewProblem, type ReviewPunch, type ReviewRequest } from '@/features/review/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'

const map = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`
const meters = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
const distance = (m: number) => m < 1000 ? `${m} m` : `${meters.format(m / 1000)} km`

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return <section className="space-y-3" aria-label={title}><h2 className="flex items-center gap-2 text-lg font-semibold">{title}<Badge variant="secondary" className="tabular-nums">{count}</Badge></h2>{children}</section>
}
const Muted = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>
const Quote = ({ children }: { children: string }) => <p className="text-sm break-words italic">“{children}”</p>

function Who({ item, children }: { item: { name: string; username: string; date: string }; children: ReactNode }) {
  return <div><h3 className="font-semibold">{item.name} <span className="font-normal text-muted-foreground">@{item.username}</span></h3><Muted>{children} · {shortDate.format(dayOf(item.date))}</Muted></div>
}

function Punch({ punch, timezone }: { punch: ReviewPunch; timezone: Timezone }) {
  const url = `/api/requests/${punch.id}/photo`
  const outside = punch.radius_m === null || punch.distance_m > punch.radius_m
  return <div className="flex gap-3">
    {punch.photo && <a href={url} target="_blank" rel="noreferrer" className="shrink-0"><img src={url} alt={`Selfie ${PUNCH_LABELS[punch.kind].toLowerCase()}`} className="size-24 rounded-lg border object-cover" /></a>}
    <div className="min-w-0 space-y-1 text-sm">
      <p className="font-medium tabular-nums">{PUNCH_LABELS[punch.kind]} {weekdayClock(timezone).format(new Date(punch.at))}</p>
      <p><a href={map(punch.latitude, punch.longitude)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><MapPin className="size-3.5" />{punch.location_name ? `${distance(punch.distance_m)} dari ${punch.location_name}` : 'Lihat di peta'}<ExternalLink className="size-3" /></a></p>
      <Muted>{outside ? `Di luar radius${punch.radius_m !== null ? ` ${punch.radius_m} m` : ''}` : 'Di dalam radius'}{punch.accuracy !== null && `, akurasi GPS ${Math.round(punch.accuracy)} m`}</Muted>
      {punch.reason && <p>{outsideLabel(punch.reason)}</p>}
      {punch.note && <Quote>{punch.note}</Quote>}
    </div>
  </div>
}

function RequestCard({ item, timezone, children }: { item: ReviewRequest; timezone: Timezone; children: ReactNode }) {
  return <Card><CardContent className="space-y-4">
    <Who item={item}>{item.kind.startsWith('overtime') ? 'Lembur insidental' : item.shift_start ? `Shift ${item.shift_start}–${item.shift_end}` : 'Absen'}</Who>
    <div className="grid gap-4 lg:grid-cols-2"><Punch punch={item} timezone={timezone} />{item.closing && <Punch punch={item.closing} timezone={timezone} />}</div>
    {item.instruction && <p className="text-sm break-words">Instruksi: {item.instruction}</p>}
    {children}
  </CardContent></Card>
}

/** Asks for the reason the employee will read. */
function NoteDialog({ title, description, submit, onClose, onSubmit }: { title: string; description: string; submit: string; onClose: () => void; onSubmit: (note: string) => Promise<void> }) {
  return <FormDialog title={title} description={description} submit={submit} busyLabel="Menyimpan…" destructive onClose={onClose} onSubmit={(data) => onSubmit(String(data.get('note')))}>
    <div className="space-y-2"><Label htmlFor="review-note">Alasan</Label><Textarea id="review-note" name="note" rows={3} required maxLength={REVIEW_NOTE_MAX} aria-describedby="review-note-help" /><p id="review-note-help" className="text-xs text-muted-foreground">Karyawan membaca alasan ini di halaman Absen.</p></div>
  </FormDialog>
}

/** The time the correction form starts with: what the employee says they forgot, or the moment of the report for a punch that is still missing. A recorded time is never replaced by the moment of a report. */
function suggested(item: ReviewProblem, timezone: Timezone): { check_in?: string; check_out?: string } {
  const at = utcToLocalInput(item.at, timezone)
  if (item.problem === 'forgot-in') return { check_in: at }
  if (item.problem === 'forgot-out') return { check_out: at }
  if (!item.attendance) return { check_in: at }
  return item.attendance.check_out_at === null && item.at > item.attendance.check_in_at ? { check_out: at } : {}
}

/** Everything that waits for an admin. A punch outside the work area counts only once it is approved here. */
export default function Review() {
  const settings = useSettings()
  const { data, error } = useQuery<ReviewList>({ queryKey: ['/api/admin/review'] })
  const [showDecided, setShowDecided] = useState(false)
  const { data: decided } = useQuery<{ requests: ReviewRequest[] }>({ queryKey: ['/api/admin/review?decided=1'], enabled: showDecided })
  const [rejecting, setRejecting] = useState<ReviewRequest | null>(null)
  const [dismissing, setDismissing] = useState<ReviewProblem | null>(null)
  const [correcting, setCorrecting] = useState<ReviewProblem | null>(null)
  const [finishing, setFinishing] = useState<AdminOvertime | null>(null)
  const [busy, setBusy] = useState<number | null>(null)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data || !settings) return <Skeleton className="h-96" />
  const { timezone } = settings
  const time = weekdayClock(timezone)
  const decide = (item: ReviewRequest, status: 'approved' | 'rejected', note = '') => request(`/api/admin/review/requests/${item.id}`, 'PUT', { status, note, closing_id: item.closing?.id ?? null })

  async function approve(item: ReviewRequest) {
    setBusy(item.id)
    try { await decide(item, 'approved'); toast.success(`Absen ${item.name} disetujui dan dicatat.`) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan keputusan.') }
    finally { setBusy(null) }
  }
  async function corrected(item: ReviewProblem, message: string) {
    setCorrecting(null)
    try { await request(`/api/admin/review/problems/${item.id}`, 'PUT', { status: 'resolved', note: '' }); toast.success(message) }
    catch (failure) { toast.error(`${message} Laporannya belum tertutup: ${failure instanceof Error ? failure.message : 'coba lagi.'}`) }
  }

  const empty = !data.requests.length && !data.problems.length && !data.overtime.length
  return <div className="space-y-8">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Perlu dicek</h1><Muted>Absen di luar area baru dihitung hadir setelah Anda setujui, dengan waktu aslinya.</Muted></div>
    {empty && <Card><CardContent className="flex items-center gap-3 text-muted-foreground"><Check className="size-5 text-green-700 dark:text-green-400" />Tidak ada yang perlu dicek.</CardContent></Card>}

    {data.requests.length > 0 && <Section title="Absen di luar area" count={data.requests.length}>
      {data.requests.map((item) => <RequestCard key={item.id} item={item} timezone={timezone}>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy !== null} onClick={() => void approve(item)}><Check />{item.closing ? 'Setujui keduanya' : 'Setujui'}</Button>
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setRejecting(item)}><X />{item.closing ? 'Tolak keduanya' : 'Tolak'}</Button>
        </div>
      </RequestCard>)}
    </Section>}

    {data.problems.length > 0 && <Section title="Laporan karyawan" count={data.problems.length}>
      {data.problems.map((item) => <Card key={item.id}><CardContent className="space-y-3">
        <Who item={item}>{problemLabel(item.problem)}</Who>
        <div className="space-y-1 text-sm">
          <p className="tabular-nums">{item.problem === 'forgot-in' ? 'Mengaku datang' : item.problem === 'forgot-out' ? 'Mengaku pulang' : 'Dilaporkan'} {time.format(new Date(item.at))}</p>
          {item.note && <Quote>{item.note}</Quote>}
          {item.message && <Muted>Pesan di HP: {item.message}</Muted>}
          <Muted>{[item.first_at && item.last_at && `Dicoba ${item.attempts}×, ${time.format(new Date(item.first_at))} sampai ${time.format(new Date(item.last_at))}`, item.device].filter(Boolean).join(' · ')}</Muted>
          <Muted>{item.attendance ? `Absensi hari itu: masuk ${time.format(new Date(item.attendance.check_in_at))}, ${item.attendance.check_out_at ? `pulang ${time.format(new Date(item.attendance.check_out_at))}` : 'belum check-out'}.` : 'Belum ada absensi hari itu.'}</Muted>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setCorrecting(item)}><Pencil />{item.attendance ? 'Koreksi absensi' : 'Tambah absensi'}</Button>
          <Button size="sm" variant="outline" onClick={() => setDismissing(item)}><X />Tutup tanpa koreksi</Button>
        </div>
      </CardContent></Card>)}
    </Section>}

    {data.overtime.length > 0 && <Section title="Lembur belum diselesaikan" count={data.overtime.length}>
      {data.overtime.map((item) => <Card key={item.id}><CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1"><Who item={item}>Mulai {item.start_at ? time.format(new Date(item.start_at)) : '–'}</Who>{item.instruction && <Quote>{item.instruction}</Quote>}</div>
        <Button size="sm" onClick={() => setFinishing(item)}><Pencil />Isi waktu selesai</Button>
      </CardContent></Card>)}
    </Section>}

    <section className="space-y-3" aria-label="Sudah diputuskan">
      <Button variant="ghost" size="sm" className="-ml-3" aria-expanded={showDecided} onClick={() => setShowDecided(!showDecided)}>{showDecided ? 'Sembunyikan' : 'Lihat'} absen di luar area yang sudah diputuskan</Button>
      {showDecided && decided?.requests.length === 0 && <Muted>Belum ada.</Muted>}
      {showDecided && decided?.requests.map((item) => <RequestCard key={item.id} item={item} timezone={timezone}>
        <p className="text-sm"><Badge variant={item.status === 'approved' ? 'success' : 'destructive'}>{item.status === 'approved' ? 'Disetujui' : 'Ditolak'}</Badge> <span className="text-muted-foreground">oleh {item.decided_by ?? 'admin yang sudah dihapus'}{item.decided_at && `, ${shortDate.format(new Date(item.decided_at))}`}{item.decision_note && `: ${item.decision_note}`}</span></p>
      </RequestCard>)}
    </section>

    {rejecting && <NoteDialog title={`Tolak absen ${rejecting.name}?`} submit="Tolak" onClose={() => setRejecting(null)}
      description={rejecting.kind === 'check-in' ? 'Hari itu dianggap belum absen. Karyawan boleh check-in lagi dari dalam area. Keputusan tidak bisa diubah.' : 'Absen ini tidak dicatat. Keputusan tidak bisa diubah, tetapi waktunya masih bisa Anda koreksi sendiri.'}
      onSubmit={async (note) => { await decide(rejecting, 'rejected', note); toast.success(`Absen ${rejecting.name} ditolak.`); setRejecting(null) }} />}
    {dismissing && <NoteDialog title={`Tutup laporan ${dismissing.name}?`} submit="Tutup laporan" description="Absensi karyawan tidak berubah." onClose={() => setDismissing(null)}
      onSubmit={async (note) => { await request(`/api/admin/review/problems/${dismissing.id}`, 'PUT', { status: 'dismissed', note }); toast.success('Laporan ditutup.'); setDismissing(null) }} />}
    {correcting && <CorrectionDialog timezone={timezone} employees={[]} onClose={() => setCorrecting(null)} onDone={(message) => void corrected(correcting, message)}
      target={correcting.attendance ? { id: correcting.attendance.id, name: correcting.name, check_in_at: correcting.attendance.check_in_at, check_out_at: correcting.attendance.check_out_at } : null}
      suggest={{ user_id: correcting.user_id, name: correcting.name, ...suggested(correcting, timezone), note: `Laporan karyawan: ${problemLabel(correcting.problem).toLowerCase()}` }} />}
    {finishing && <OvertimeCorrectionDialog session={finishing} timezone={timezone} onClose={() => setFinishing(null)} onDone={(message) => { toast.success(message); setFinishing(null) }} />}
  </div>
}
