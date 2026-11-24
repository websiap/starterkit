/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Maximize, RefreshCw } from 'lucide-react'
import { Button } from '@/ui/components/button'
import type { KioskState } from '../contract'

// The branch screen at `/kiosk`. It has no account: it holds a cookie the server gave it, shows a pairing code until a
// branch admin enters it, then the rotating attendance QR. The branch secret never reaches this page, only the token.

type Pending = Extract<KioskState, { status: 'pending' }>
type Paired = Extract<KioskState, { status: 'paired' }>

async function call(path: string, post = false): Promise<KioskState> {
  const response = await fetch(path, { method: post ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: post ? '{}' : undefined, credentials: 'same-origin' })
  const data = await response.json() as KioskState & { error?: string }
  if (!response.ok) throw new Error(data.error ?? 'Gagal menghubungi server.')
  return data
}

/** The QR as an SVG built from the generator's modules (no HTML injected). The library loads only on this page. */
function Qr({ value }: { value: string }) {
  const [rows, setRows] = useState<boolean[][] | null>(null)
  useEffect(() => {
    let live = true
    void import('qrcode-generator').then(({ default: qrcode }) => {
      const qr = qrcode(0, 'M')
      qr.addData(value); qr.make()
      const size = qr.getModuleCount()
      if (live) setRows(Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => qr.isDark(r, c))))
    })
    return () => { live = false }
  }, [value])
  if (!rows) return <div className="aspect-square w-full animate-pulse rounded-lg bg-muted" />
  const n = rows.length
  const path = rows.flatMap((row, r) => row.map((dark, c) => dark ? `M${c + 4} ${r + 4}h1v1h-1z` : '')).join('')
  return <svg viewBox={`0 0 ${n + 8} ${n + 8}`} className="aspect-square w-full rounded-lg bg-white" role="img" aria-label="Kode QR absensi" shapeRendering="crispEdges"><path d={path} fill="#000" /></svg>
}

const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export default function Kiosk() {
  const [state, setState] = useState<KioskState | null>(null)
  const [problem, setProblem] = useState('')
  const [now, setNow] = useState(Date.now())
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    let live = true
    async function tick() {
      let next = 3000
      try {
        let current = await call('/api/kiosk/state')
        if (current.status === 'new') current = await call('/api/kiosk/pair', true)
        if (!live) return
        setState(current); setProblem('')
        if (current.status === 'paired') next = Math.max(1500, new Date(current.windowEndsAt).getTime() - Date.now() + 400)
        else if (current.status === 'branch_inactive') next = 15000
        else if (current.status === 'pending') next = 3000
      } catch (error) {
        if (!live) return
        setProblem(error instanceof Error ? error.message : 'Gagal menghubungi server.'); next = 10000
      }
      timer.current = window.setTimeout(() => void tick(), next)
    }
    void tick()
    const clock = window.setInterval(() => setNow(Date.now()), 500)
    return () => { live = false; window.clearTimeout(timer.current); window.clearInterval(clock) }
  }, [])

  const seconds = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000))

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center gap-6 bg-background p-6 text-foreground">
      <Button variant="ghost" size="icon" className="absolute right-3 top-3" aria-label="Layar penuh" onClick={() => void document.documentElement.requestFullscreen?.()}><Maximize /></Button>
      {problem && <p role="alert" className="rounded-md bg-destructive/10 px-4 py-2 text-sm text-destructive">{problem} Mencoba lagi…</p>}
      {!state ? <p className="text-muted-foreground">Menghubungkan…</p> : state.status === 'pending' ? <PendingView state={state} left={seconds(state.expiresAt)} /> : state.status === 'paired' ? <PairedView state={state} left={seconds(state.windowEndsAt)} /> : state.status === 'branch_inactive' ? (
        <div className="max-w-md space-y-2 text-center"><h1 className="text-2xl font-semibold">Cabang ini dinonaktifkan</h1><p className="text-muted-foreground">Hubungi Admin Pusat. Layar akan menyala lagi bila cabang diaktifkan.</p></div>
      ) : <p className="text-muted-foreground">Meminta kode pemasangan…</p>}
    </main>
  )
}

function PendingView({ state, left }: { state: Pending; left: number }) {
  return (
    <div className="max-w-xl space-y-6 text-center">
      <h1 className="text-2xl font-semibold">Pasangkan layar ini</h1>
      <p className="text-muted-foreground">Admin cabang membuka <strong>Presensi guru › Perangkat kiosk › Pasangkan perangkat</strong> lalu mengetik kode ini.</p>
      <div className="font-mono text-6xl font-bold tracking-[0.2em] sm:text-7xl" aria-label={`Kode ${state.code.split('').join(' ')}`}>{state.code.slice(0, 4)}-{state.code.slice(4)}</div>
      <p className="text-sm text-muted-foreground">Berlaku {clockText(left)}. {left === 0 && <span className="inline-flex items-center gap-1"><RefreshCw className="size-3" />Meminta kode baru…</span>}</p>
    </div>
  )
}

function PairedView({ state, left }: { state: Paired; left: number }) {
  const url = `${location.origin}/app/presensi/scan?b=${state.branchId}&t=${state.token}`
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
      <div><h1 className="text-2xl font-semibold">{state.branch}</h1><p className="text-sm text-muted-foreground">{state.device} · {new Date(`${state.today}T00:00:00Z`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</p></div>
      <div className="w-full max-w-sm"><Qr value={url} /></div>
      <div className="space-y-1"><p className="text-sm text-muted-foreground">Atau ketik kode</p><p className="font-mono text-4xl font-bold tracking-[0.3em]">{state.code}</p><p className="text-xs text-muted-foreground">Berganti dalam {left} detik</p></div>
      <p className="text-sm text-muted-foreground">Hari ini: {state.counts.arrived} dari {state.counts.scheduled} guru sudah datang · {state.counts.left} sudah pulang</p>
    </div>
  )
}
