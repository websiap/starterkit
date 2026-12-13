/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, RefreshCw, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { PING, type KioskWaiterView, type OccupiedTable, type QueueItem, type ReadyGroup } from '../contract'
import { SERVICE_TYPE_LABELS } from '../app/cashier/labels'
import { timeOf } from '../app/fulfillment/status'
import { useWakeLock } from './useWakeLock'

const MUTE_KEY = 'resto.kiosk.waiter.muted'

function useReadySound(keys: string | undefined, muted: boolean) {
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (keys === undefined) return
    const now = new Set(keys ? keys.split(',') : [])
    const fresh = seen.current !== null && [...now].some((k) => !seen.current!.has(k))
    seen.current = now
    if (!fresh || muted) return
    try {
      const audio = new AudioContext()
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      tone.frequency.value = 1046
      gain.gain.setValueAtTime(0.18, audio.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.35)
      tone.connect(gain).connect(audio.destination)
      tone.onended = () => void audio.close()
      tone.start()
      tone.stop(audio.currentTime + 0.35)
    } catch { /* audio unavailable */ }
  }, [keys, muted])
}

function groupTitle(group: ReadyGroup) {
  const first = group.items[0]
  if (group.kind === 'TABLE') return `Meja ${group.tableLabel}`
  const base = first.serviceType === 'TAKEAWAY' ? `${SERVICE_TYPE_LABELS.TAKEAWAY} · ${group.billNumber}` : `Tanpa meja · ${group.billNumber}`
  return first.customerName ? `${base} · ${first.customerName}` : base
}

export default function WaiterDisplay({ screenName, outletName, outletCode, onRevoked }: {
  screenName: string
  outletName: string
  outletCode: string
  onRevoked: () => void
}) {
  const [view, setView] = useState<KioskWaiterView | null>(null)
  const [error, setError] = useState('')
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState<Set<number>>(new Set())
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })
  const [fullscreen, setFullscreen] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useWakeLock()

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/kiosk/waiter/view', { cache: 'no-store' })
      if (res.status === 401) { onRevoked(); return }
      const body = await res.json() as KioskWaiterView & { error?: string }
      if (!res.ok) { setError(body.error ?? 'Gagal memuat daftar siap antar.'); return }
      setView(body)
      setError('')
    } catch {
      setError('Tidak dapat terhubung ke server.')
    }
  }, [onRevoked])

  useEffect(() => { void load() }, [load])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t) }, [])
  useEffect(() => { const t = setInterval(() => { if (!live) void load() }, 15_000); return () => clearInterval(t) }, [live, load])

  useEffect(() => {
    let closed = false
    let socket: WebSocket | null = null
    let pingTimer: ReturnType<typeof setInterval> | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let delay = 1000

    function connect() {
      if (closed) return
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${proto}//${location.host}/api/kiosk/live`)
      socket = ws
      ws.onopen = () => {
        setLive(true)
        delay = 1000
        void load()
        pingTimer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(PING) }, 25_000)
      }
      ws.onmessage = (event) => {
        if (typeof event.data === 'string' && event.data !== 'pong') void load()
      }
      ws.onclose = (event) => {
        setLive(false)
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null }
        if (closed) return
        if (event.code === 4001) { onRevoked(); return }
        reconnectTimer = setTimeout(connect, delay)
        delay = Math.min(delay * 2, 15_000)
      }
      ws.onerror = () => { ws.close() }
    }

    connect()
    return () => {
      closed = true
      if (pingTimer) clearInterval(pingTimer)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      socket?.close()
    }
  }, [load, onRevoked])

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const readyItemKeys = view?.groups.flatMap((g) => g.items.map((i) => String(i.id))).join(',')
  useReadySound(readyItemKeys, muted)

  async function deliver(item: QueueItem) {
    setBusy((b) => new Set(b).add(item.id))
    try {
      const res = await fetch('/api/kiosk/waiter/deliver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: item.id }),
      })
      if (res.status === 401) { onRevoked(); return }
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string }
        toast.error(body.error ?? 'Gagal menandai sudah diantar.')
      } else {
        toast.success(`${item.name} diantar.`)
      }
      await load()
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setBusy((b) => { const n = new Set(b); n.delete(item.id); return n })
    }
  }

  async function deliverGroup(group: ReadyGroup) {
    const ids = group.items.map((i) => i.id)
    setBusy((b) => { const n = new Set(b); ids.forEach((id) => n.add(id)); return n })
    let ok = 0
    try {
      for (const item of group.items) {
        const res = await fetch('/api/kiosk/waiter/deliver', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemId: item.id }),
        })
        if (res.status === 401) { onRevoked(); return }
        if (res.ok) ok++
      }
      if (ok > 0) toast.success(`${ok} item untuk ${groupTitle(group)} diantar.`)
      else toast.error('Gagal menandai sudah diantar.')
      await load()
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setBusy((b) => { const n = new Set(b); ids.forEach((id) => n.delete(id)); return n })
    }
  }

  async function release(table: OccupiedTable) {
    setBusy((b) => new Set(b).add(-table.id))
    try {
      const res = await fetch('/api/kiosk/waiter/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tableId: table.id }),
      })
      if (res.status === 401) { onRevoked(); return }
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string }
        toast.error(body.error ?? 'Gagal melepas meja.')
      } else {
        toast.success(`Meja ${table.label} dilepas.`)
      }
      await load()
    } catch {
      toast.error('Tidak dapat terhubung ke server.')
    } finally {
      setBusy((b) => { const n = new Set(b); n.delete(-table.id); return n })
    }
  }

  const toggleSound = () => setMuted((m) => {
    const next = !m
    try { localStorage.setItem(MUTE_KEY, next ? '1' : '0') } catch { /* ignore */ }
    return next
  })

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen?.()
  }

  const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(new Date(now))

  return <div className="flex min-h-screen flex-col bg-background text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-lg font-semibold leading-tight">{view?.screenName ?? screenName}</h1>
          <p className="text-xs text-muted-foreground">{view?.outletName ?? outletName} · {view?.outletCode ?? outletCode} · Layar pelayan</p>
        </div>
        <Badge variant={live ? 'default' : 'secondary'} className="gap-1">
          {live ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
          {live ? 'Terhubung' : 'Menghubungkan…'}
        </Badge>
      </div>
      <div className="flex items-center gap-2">
        <span className="font-mono text-lg font-semibold tabular-nums">{clock}</span>
        <Button variant="outline" size="icon" onClick={() => void load()} aria-label="Muat ulang"><RefreshCw className="size-4" /></Button>
        <Button variant="outline" size="icon" onClick={toggleSound} aria-label={muted ? 'Nyalakan bunyi' : 'Matikan bunyi'}>
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </Button>
        <Button variant="outline" size="icon" onClick={toggleFullscreen} aria-label={fullscreen ? 'Keluar layar penuh' : 'Layar penuh'}>
          {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </Button>
      </div>
    </header>

    <main className="flex-1 space-y-8 p-4">
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      {!view ? <p className="py-16 text-center text-muted-foreground">Memuat daftar siap antar…</p> : <>
        {!view.waiterScreen && <Alert role="status"><AlertDescription>Outlet ini belum mengaktifkan <strong>Pakai layar pelayan</strong> di <strong>Layar → Layar pelayan</strong>. Pesanan selesai dari dapur langsung dianggap sudah diantar.</AlertDescription></Alert>}

        {view.waiterScreen && <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Siap diantar</h2>
            <Badge variant="outline">{view.groups.reduce((n, g) => n + g.items.length, 0)} item</Badge>
          </div>
          {!view.groups.length
            ? <div className="rounded-xl border border-dashed py-16 text-center">
              <p className="text-xl font-semibold text-muted-foreground">Belum ada pesanan siap diantar</p>
              <p className="mt-1 text-sm text-muted-foreground">Pesanan yang selesai dari dapur akan muncul otomatis di sini.</p>
            </div>
            : <ul className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
              {view.groups.map((group) => {
                const groupBusy = group.items.some((i) => busy.has(i.id))
                return <li key={group.key} className="space-y-3 rounded-xl border bg-card p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold">{groupTitle(group)}</h3>
                    {group.items.length >= 2 && <Button size="sm" variant="secondary" disabled={groupBusy} onClick={() => void deliverGroup(group)}>
                      {groupBusy ? 'Memproses…' : `Antar semua (${group.items.length})`}
                    </Button>}
                  </div>
                  <ul className="divide-y">
                    {group.items.map((item) => <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="text-lg font-semibold">{item.qty} × {item.name}</div>
                        {item.modifiers.length > 0 && <div className="text-sm text-muted-foreground">{item.modifiers.join(', ')}</div>}
                        {item.note && <div className="text-sm font-medium text-amber-700 dark:text-amber-400">Catatan: {item.note}</div>}
                        <div className="text-xs text-muted-foreground">
                          {group.kind === 'TABLE' && <span className="font-mono">{item.billNumber} · </span>}
                          {item.stationName ?? 'Tanpa dapur'} · siap {timeOf(item.statusChangedAt)}
                        </div>
                      </div>
                      <Button className="h-11 shrink-0 text-base sm:min-w-36" disabled={busy.has(item.id)} onClick={() => void deliver(item)}>
                        {busy.has(item.id) ? 'Memproses…' : 'Sudah diantar'}
                      </Button>
                    </li>)}
                  </ul>
                </li>
              })}
            </ul>}
        </section>}

        {view.tables.length > 0 && <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Meja terisi</h2>
            <Badge variant="outline">{view.tables.length} meja</Badge>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {view.tables.map((t) => <li key={t.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs">
              <div>
                <div className="text-base font-semibold">Meja {t.label}{t.area ? ` · ${t.area}` : ''}</div>
                <p className="text-xs text-muted-foreground">{t.bills.length} pesanan</p>
              </div>
              {t.canRelease
                ? <p className="text-sm text-emerald-700 dark:text-emerald-400">Semua pesanan lunas dan sudah diantar.</p>
                : <ul className="space-y-1 text-xs text-muted-foreground">{t.blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
              <Button className="mt-auto h-11 w-full" variant={t.canRelease ? 'default' : 'outline'} disabled={!t.canRelease || busy.has(-t.id)} onClick={() => void release(t)}>
                {busy.has(-t.id) ? 'Memproses…' : `Lepas meja ${t.label}`}
              </Button>
            </li>)}
          </ul>
        </section>}
      </>}
    </main>
  </div>
}
