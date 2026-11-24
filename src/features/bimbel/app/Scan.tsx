/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Camera, CircleAlert, CircleCheck, ScanLine } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import { ATTENDANCE_LABEL, parseId, type MyAttendance, type ScanResult } from '../contract'
import { Field } from './fields'
import { useMe } from './me'

type Outcome = { ok: true; result: ScanResult } | { ok: false; message: string }

/** Reads `b` and `t` from the address a kiosk QR holds, or null for any other QR. */
function fromQr(text: string): { branchId: number; token: string } | null {
  try {
    const url = new URL(text, location.origin)
    const branchId = parseId(url.searchParams.get('b')); const token = url.searchParams.get('t')
    return url.pathname === '/app/presensi/scan' && branchId !== null && token ? { branchId, token } : null
  } catch { return null }
}

export default function Scan() {
  const { me, loading } = useMe()
  const [params, setParams] = useSearchParams()
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(false)
  const [camera, setCamera] = useState<'off' | 'on' | 'denied'>('off')
  const [branch, setBranch] = useState('')
  const [code, setCode] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const sent = useRef(false)
  const status = useQuery<MyAttendance>({ queryKey: ['/api/bimbel/me/attendance'], enabled: me?.role === 'guru' })

  const submit = useCallback(async (body: { branchId: number; token?: string; code?: string }) => {
    if (sent.current) return
    sent.current = true; setBusy(true)
    try { setOutcome({ ok: true, result: await request<ScanResult>('/api/bimbel/attendance/scan', 'POST', body) }) }
    catch (error) { setOutcome({ ok: false, message: error instanceof RequestError || error instanceof Error ? error.message : 'Gagal absen.' }) }
    finally { setBusy(false); sent.current = false }
  }, [])

  const stop = useCallback(() => { stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; setCamera('off') }, [])

  // A QR opened by the phone's camera app lands here with ?b=&t=: send it once, then clean the address.
  useEffect(() => {
    const branchId = parseId(params.get('b')); const token = params.get('t')
    if (me?.role === 'guru' && branchId !== null && token) { setParams({}, { replace: true }); void submit({ branchId, token }) }
  }, [me, params, setParams, submit])

  useEffect(() => () => stop(), [stop])

  async function start() {
    setOutcome(null)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      stream.current = media; setCamera('on')
      const { default: jsQR } = await import('jsqr')
      const player = video.current!
      player.srcObject = media; await player.play()
      const canvas = document.createElement('canvas'); const context = canvas.getContext('2d', { willReadFrequently: true })!
      const look = () => {
        if (!stream.current) return
        if (player.videoWidth) {
          canvas.width = player.videoWidth; canvas.height = player.videoHeight
          context.drawImage(player, 0, 0)
          const found = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
          const parsed = found ? fromQr(found.data) : null
          if (parsed) { stop(); void submit(parsed); return }
        }
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    } catch { stop(); setCamera('denied') }
  }

  if (loading || !me) return <Skeleton className="h-60 w-full" />
  if (me.role !== 'guru') return <EmptyState icon={ScanLine} title="Halaman ini untuk guru" description="Admin melihat kehadiran di menu Presensi guru." />
  const today = status.data?.today

  return (
    <div className="mx-auto max-w-md space-y-6">
      <PageHeader title="Absen" description="Pindai QR di layar cabang untuk absen datang, lalu lagi untuk absen pulang." />
      {outcome && (
        <div role="status" className={`space-y-1 rounded-xl border p-6 text-center ${outcome.ok ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-red-300 bg-red-50 text-red-900'}`}>
          {outcome.ok ? <CircleCheck className="mx-auto size-10" /> : <CircleAlert className="mx-auto size-10" />}
          <p className="text-2xl font-bold">{outcome.ok ? (outcome.result.action === 'check_in' ? `Datang ${outcome.result.time}` : `Pulang ${outcome.result.time}`) : 'Belum berhasil'}</p>
          <p className="text-sm">{outcome.ok ? outcome.result.branchName : outcome.message}</p>
        </div>
      )}
      <div className="space-y-3">
        {camera === 'on' ? (
          <div className="space-y-2"><video ref={video} className="aspect-square w-full rounded-lg bg-black object-cover" muted playsInline /><Button variant="outline" className="w-full" onClick={stop}>Tutup kamera</Button></div>
        ) : (
          <Button className="h-14 w-full text-base" onClick={() => void start()} disabled={busy}><Camera />Pindai QR</Button>
        )}
        {camera === 'denied' && <Alert><AlertDescription>Kamera tidak bisa dipakai. Izinkan akses kamera, atau ketik kode 6 angka dari layar di bawah.</AlertDescription></Alert>}
        {camera === 'on' && <video ref={video} className="hidden" />}
      </div>
      <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); const id = parseId(branch || (me.branches.length === 1 ? String(me.branches[0]!.id) : '')); if (id !== null) void submit({ branchId: id, code }) }}>
        <h2 className="text-sm font-semibold">Ketik kode</h2>
        {me.branches.length > 1 && (
          <Field label="Cabang" htmlFor="scan-branch">
            <Select value={branch} onValueChange={setBranch}><SelectTrigger id="scan-branch" className="w-full"><SelectValue placeholder="Pilih cabang" /></SelectTrigger><SelectContent>{me.branches.map(item => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent></Select>
          </Field>
        )}
        <Field label="Kode 6 angka" htmlFor="scan-code"><Input id="scan-code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className="text-center font-mono text-2xl tracking-[0.3em]" /></Field>
        <Button type="submit" className="w-full" disabled={busy || code.length !== 6 || (me.branches.length > 1 && !branch)}>Absen</Button>
      </form>
      <section className="rounded-lg border p-4 text-sm">
        <h2 className="mb-2 font-semibold">Hari ini</h2>
        {status.isLoading ? <Skeleton className="h-6 w-40" /> : today ? <p>{ATTENDANCE_LABEL[today.status]}{today.checkIn && ` · datang ${today.checkIn}`}{today.checkOut && ` · pulang ${today.checkOut}`} <span className="text-muted-foreground">({today.branchName})</span></p> : <p className="text-muted-foreground">Belum absen.</p>}
      </section>
    </div>
  )
}
